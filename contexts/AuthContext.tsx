import { Alert, AppState } from 'react-native';
import { clearOnboardingDraft } from '../lib/accountPrivacyCleanup';
import { beginInitialCheckIn, setupOwner } from '../lib/onboardingHandoff';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';

import { supabase } from '../lib/supabase';
import { clearSubscriptionSnapshot } from '../lib/nativeSubscriptions';
import {
  enrollBiometricCredential,
  isBiometricAvailable,
  hasBiometricCredentials,
} from '../lib/biometric';
import { isOnboardingComplete, type OnboardingProfile } from '../lib/onboarding';
import { analyticsLifecycle } from '../lib/analytics';
import { pauseAndClearOfflineUser, resumeOfflineSyncUser } from '../lib/offlineSync';
import { invalidateHealthSyncs } from '../lib/healthSyncCore';
import { AccountPrivacyRecovery } from '../components/settings/AccountPrivacySheet';

type AuthResult = {
  error: string | null;
  authenticated?: boolean;
};

// Where the emailed password-reset link should land. Mirrors the web
// (`/auth/callback?next=/auth/reset-password`) so mobile reuses the web reset UI.
const WEB_URL = 'https://www.dadhealth.co.uk';

interface AuthContextType {
  user: User | null;
  session: Session | null;
  /** True until the initial session has been hydrated from SecureStore. */
  loading: boolean;
  /**
   * Whether the signed-in user has completed Phase 1 onboarding.
   * `null` while unknown (no user, or the profile is still being fetched).
   */
  onboardingComplete: boolean | null;
  onboardingLoading: boolean;
  accountDeletionPending: boolean;
  /** Re-fetch onboarding status and report whether the new flow is complete. */
  refreshOnboarding: () => Promise<boolean>;
  acceptSavedOnboarding: (profile: OnboardingProfile & { user_id: string }) => boolean;
  signUp: (email: string, password: string, fullName?: string) => Promise<AuthResult>;
  signIn: (email: string, password: string) => Promise<AuthResult>;
  /** Send a password-reset email (same behaviour as the web AuthModal). */
  resetPassword: (email: string) => Promise<AuthResult>;
  signOut: () => Promise<void>;
  /**
   * Set (email only — never the password) after a successful password sign-in
   * when the device supports biometrics and none are enrolled yet. Non-null =>
   * the enrollment modal should offer to enable biometric login.
   */
  pendingBiometricEnrollment: { email: string } | null;
  /**
   * Resolve the existing enrollment prompt. `enable` registers a separately
   * revocable per-device credential; no password or copied session is stored.
   */
  completeBiometricEnrollment: (enable: boolean) => Promise<AuthResult>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  session: null,
  loading: true,
  onboardingComplete: null,
  onboardingLoading: true,
  accountDeletionPending: false,
  refreshOnboarding: async () => false,
  acceptSavedOnboarding: () => false,
  signUp: async () => ({ error: null }),
  signIn: async () => ({ error: null }),
  resetPassword: async () => ({ error: null }),
  signOut: async () => {},
  pendingBiometricEnrollment: null,
  completeBiometricEnrollment: async () => ({ error: null }),
});

export const useAuth = () => useContext(AuthContext);


type AuthOperation = 'signin' | 'signup' | 'reset';

function safeAuthError(
  error: unknown,
  operation: AuthOperation
): string {
  const details = error && typeof error === 'object'
    ? error as { code?: string; status?: number; name?: string }
    : {};

  const { code, status, name } = details;

  if (
    status === 429 ||
    code === 'over_request_rate_limit' ||
    code === 'over_email_send_rate_limit'
  ) {
    return 'Too many attempts. Please wait and try again.';
  }

  if (name === 'AuthRetryableFetchError' || name === 'TypeError') {
    return 'Unable to connect. Check your internet connection and try again.';
  }

  if (typeof status === 'number' && status >= 500) {
    return 'The service is temporarily unavailable. Please try again later.';
  }

  if (operation === 'signup' && code === 'weak_password') {
    return 'Choose a stronger, unique password that is harder to guess.';
  }

  if (operation === 'signin') {
    return 'Incorrect email or password.';
  }

  if (operation === 'reset') {
    return 'We could not process your request. Please try again.';
  }

  return 'We could not create your account. Please try again.';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => { if (!loading) return analyticsLifecycle(user?.id ?? null); }, [loading, user?.id]);
  const lastAuthenticatedUserId = useRef<string | null>(null);
  const [onboarding, setOnboarding] = useState<{ owner: string; complete: boolean | null; loading: boolean } | null>(null);
  const onboardingRequest = useRef(0);
  const verifiedCompletion = useRef<boolean | null>(null);
  const [deletionPendingOwner, setDeletionPendingOwner] =
    useState<string | null>(null);
  const accountDeletionPending =
    Boolean(user?.id && deletionPendingOwner === user.id);
  const onboardingComplete = onboarding?.owner === user?.id ? onboarding?.complete ?? null : null;
  setupOwner(user?.id, onboardingComplete);
  const onboardingLoading = Boolean(user?.id) && (!onboarding || onboarding.owner !== user?.id || onboarding.loading);
  // The enrollment prompt keeps only the email needed by the existing UI.
  // Device credentials are generated locally only after the user opts in.
  const [pendingEnrollment, setPendingEnrollment] = useState<{
    email: string;
    owner: string;
  } | null>(null);

 useEffect(() => {
  const {
    data: { subscription },
  } = supabase.auth.onAuthStateChange((_event, nextSession) => {
    const previousUserId = lastAuthenticatedUserId.current;
    if (previousUserId !== (nextSession?.user.id ?? null)) {
      clearSubscriptionSnapshot();
      setPendingEnrollment(null);
      if (previousUserId) {
        void pauseAndClearOfflineUser(previousUserId).catch(() => undefined);
      }
      onboardingRequest.current++;
      verifiedCompletion.current = null;
      setOnboarding(null);
      setDeletionPendingOwner(null);
      // Discard any native health read or upload started by the previous account.
      invalidateHealthSyncs();
    }
    setSession(nextSession);
    setUser(nextSession?.user ?? null);

    if (nextSession?.user.id) {
      lastAuthenticatedUserId.current = nextSession.user.id;
    } else {
      lastAuthenticatedUserId.current = null;
      setPendingEnrollment(null);
    }

    setLoading(false);
  });

  return () => { onboardingRequest.current++; subscription.unsubscribe(); };
}, []);

  // A foreground read can confirm the save before the upsert response arrives.
  const applyOnboarding = useCallback((owner: string, complete: boolean) => {
    if (complete && verifiedCompletion.current === false) beginInitialCheckIn(owner);
    verifiedCompletion.current = complete;
    setOnboarding({ owner, complete, loading: false });
  }, []);

  // Fetch onboarding status whenever the signed-in user changes. Kept separate
  // from the auth listener so it's a profile read, not an auth round-trip.
  const loadOnboarding = useCallback(async (userId: string): Promise<boolean> => {
    const request = ++onboardingRequest.current;
    const isCurrent = () => request === onboardingRequest.current && lastAuthenticatedUserId.current === userId;
    setOnboarding(previous => ({ owner: userId, complete: previous?.owner === userId ? previous.complete : null, loading: true }));

    try {
      const availability = await supabase.rpc(
        'privacy_current_account_available'
      );

      if (!isCurrent()) return false;
      if (availability.error) throw availability.error;

      if (availability.data === false) {
        setDeletionPendingOwner(userId);
        setPendingEnrollment(null);
        setOnboarding({
          owner: userId,
          complete: null,
          loading: false,
        });
        return false;
      }

      if (availability.data !== true)
        throw new Error('Account availability unknown');

      setDeletionPendingOwner(null);

      const { data, error } = await supabase
        .from('user_profile')
        .select('goals,custody_pattern,onboarding_complete')
        .eq('user_id', userId)
        .maybeSingle();

      if (error) throw error;
      if (!isCurrent()) return false;
      if (!data) {
        // Deletion RLS deliberately hides the profile. Absence alone is not
        // evidence that this is a new account needing onboarding. The existing
        // AccountPrivacyRecovery resumes the persisted operation independently.
        const availability = await supabase.rpc('privacy_current_account_available');
        if (!isCurrent()) return false;
        if (availability.error || availability.data !== true) {
          if (!availability.error && availability.data === false) {
            setDeletionPendingOwner(userId);
            setPendingEnrollment(null);
          }
          setOnboarding({ owner: userId, complete: null, loading: false });
          return false;
        }
      }
      const complete = isOnboardingComplete(data);
      applyOnboarding(userId, complete);
      return complete;
    } catch {
      // A failed read is not evidence of incomplete onboarding. Retain only
      // this account's verified result; otherwise leave completion unknown.
      if (isCurrent()) setOnboarding(previous => ({
        owner: userId, complete: previous?.owner === userId ? previous.complete : null, loading: false,
      }));
      return false;
    }
  }, [applyOnboarding]);

  useEffect(() => {
    const userId = user?.id;
    if (!userId) {
      return;
    }
    void loadOnboarding(userId);

    const foreground = AppState.addEventListener(
      'change',
      state => {
        if (
          state === 'active' &&
          lastAuthenticatedUserId.current === userId
        ) {
          void loadOnboarding(userId);
        }
      }
    );

    return () => foreground.remove();
  }, [user?.id, loadOnboarding]);

  const refreshOnboarding = useCallback(async (): Promise<boolean> => {
    if (!user?.id) return false;
    return loadOnboarding(user.id);
  }, [user?.id, loadOnboarding]);

  useEffect(() => {
    if (user?.id && onboardingComplete === true) {
      // Cleanup is serialized with draft writes and never blocks navigation.
      void clearOnboardingDraft(user.id).catch(() => {});
    }
  }, [user?.id, onboardingComplete]);

  const acceptSavedOnboarding = useCallback((profile: OnboardingProfile & { user_id: string }) => {
    const owner = user?.id;
    if (!owner || owner !== lastAuthenticatedUserId.current || profile.user_id !== owner ||
        accountDeletionPending || onboardingComplete === null ||
        profile.onboarding_complete !== true || !isOnboardingComplete(profile)) return false;

    if (verifiedCompletion.current === true) return true;
    if (verifiedCompletion.current !== false) return false;
    // The returned row is newer than any profile read started before this save.
    onboardingRequest.current++;
    applyOnboarding(owner, true);
    return true;
  }, [user?.id, accountDeletionPending, onboardingComplete, applyOnboarding]);

  const signUp = useCallback(async (email: string, password: string, fullName?: string): Promise<AuthResult> => {
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      ...(fullName?.trim() ? {
        options: {
          data: { full_name: fullName.trim() },
        },
      } : {}),
    });
    if (
      error?.code === 'user_already_exists' ||
      error?.code === 'email_exists'
    ) {
      return { error: null };
    }

    return {
      error: error ? safeAuthError(error, 'signup') : null,
      authenticated: !error && Boolean(data.session),
    };
  }, []);

 const signIn = useCallback(
  async (email: string, password: string): Promise<AuthResult> => {
    const trimmed = email.trim();

    const { data, error } = await supabase.auth.signInWithPassword({
      email: trimmed,
      password,
    });

    if (error) {
      return { error: safeAuthError(error, 'signin') };
    }

    try {
      const owner = data.session?.user.id;
      if (!owner) return { error: 'Sign-in did not return a session. Please try again.' };

      const biometricAvailable = await isBiometricAvailable();
      const enrolled = await hasBiometricCredentials(owner);

      if (
        biometricAvailable &&
        !enrolled &&
        lastAuthenticatedUserId.current === owner
      ) {
        setPendingEnrollment({ email: trimmed, owner });
      }
    } catch {}

    return { error: null };
  },
  [],
);

  const resetPassword = useCallback(async (email: string): Promise<AuthResult> => {
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${WEB_URL}/auth/callback?next=/auth/reset-password`,
    });
    if (error?.code === 'user_not_found') {
      return { error: null };
    }

    return { error: error ? safeAuthError(error, 'reset') : null };
  }, []);

  const completeBiometricEnrollment = useCallback(
    async (enable: boolean) => {
      const creds = pendingEnrollment;

      if (!enable || !creds) {
        setPendingEnrollment(current => current === creds ? null : current);
        return { error: null };
      }

      try {
        const { data } = await supabase.auth.getSession();
        const accessToken = data.session?.access_token;
        if (!accessToken || data.session?.user.id !== creds.owner) {
          return { error: 'Your sign-in session ended before biometric login could be enabled. Sign in again and retry.' };
        }

        const result = await enrollBiometricCredential(accessToken);
        if (!result.success) {
          return { error: result.error ?? 'Biometric login could not be enabled. Please try again.' };
        }

        setPendingEnrollment(current => current === creds ? null : current);
        return { error: null };
      } catch {
        return { error: 'Biometric login could not be enabled right now. Please try again.' };
      }
    },
    [pendingEnrollment]
  );

  const logoutInProgress = useRef(false);

  const signOut = useCallback(async () => {
    if (logoutInProgress.current) return;
    logoutInProgress.current = true;

    const signedOutUserId = user?.id;

    try {
      clearSubscriptionSnapshot();
      setPendingEnrollment(null);
      invalidateHealthSyncs();

      if (signedOutUserId) {
        await pauseAndClearOfflineUser(signedOutUserId);
      }

      if (lastAuthenticatedUserId.current !== signedOutUserId) {
        return;
      }

      const { error } = await supabase.auth.signOut({ scope: 'local' });

      if (error) throw error;
    } catch {
      if (!signedOutUserId || lastAuthenticatedUserId.current !== signedOutUserId) return;
      try {
        const { data, error } = await supabase.auth.getSession();
        if (!error && data.session?.user.id === signedOutUserId && !accountDeletionPending) {
          const available = await supabase.rpc('privacy_current_account_available');
          if (!available.error && available.data === true && lastAuthenticatedUserId.current === signedOutUserId) {
            resumeOfflineSyncUser(signedOutUserId);
          }
        }
      } catch {
        // Keep private writes paused until account availability can be verified.
      }
      if (lastAuthenticatedUserId.current !== signedOutUserId) return;
      Alert.alert(
        'Unable to sign out',
        'Sign-out could not be completed. Please try again.'
      );
    } finally {
      logoutInProgress.current = false;
    }
  }, [user?.id, accountDeletionPending]);

const value: AuthContextType = {
  user,
  session,
  loading,
  onboardingComplete,
  onboardingLoading,
  accountDeletionPending,
  refreshOnboarding,
  acceptSavedOnboarding,
  signUp,
  signIn,
  resetPassword,
  signOut,
  pendingBiometricEnrollment: pendingEnrollment && pendingEnrollment.owner === user?.id
    ? { email: pendingEnrollment.email }
    : null,
  completeBiometricEnrollment,
};

return (
  <AuthContext.Provider value={value}>
    {children}
    <AccountPrivacyRecovery />
  </AuthContext.Provider>
)
};
