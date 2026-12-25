import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';
import { AppState, Platform } from 'react-native';
import { webUrl } from '../lib/webUrl';

// Configure before subscribing. iOS supplies link status but NetInfo otherwise
// requires Google's generate_204 endpoint to be reachable on this network.
if (Platform.OS === 'ios') {
  NetInfo.configure({
    reachabilityUrl: webUrl,
    reachabilityMethod: 'HEAD',
    // An HTTP error from our own server still proves connectivity.
    reachabilityTest: async response => response.status > 0 &&
      (response.url === webUrl || response.url.startsWith(webUrl + '/')),
  });
}

export type OfflineAction = 'community_post' | 'community_thread' | 'community_update' | 'cook_together' | 'dad_days_open' | 'dad_days_search' | 'dad_days_save' | 'dad_days_remove' | 'weekly_challenge' | 'present_dad' | 'ai_workout' | 'meal_plan' | 'milestone_update' | 'notification_settings' | 'profile_photo' | 'therapist_booking' | 'workout_log' | 'subscriptions';

/**
 * Transient bottom snackbar. Used for short connectivity transitions and
 * attempted network-only actions. Feature and form errors stay inline next to
 * the action that produced them.
 */
export type ConnectivityToast = {
  id: number;
  message: string;
  tone: 'error' | 'online' | 'neutral';
};

/**
 * Legacy offline state shape retained for compatibility; rendered by the
 * global bottom connectivity toast now.
 */
type NetworkContextValue = {
  isOffline: boolean;
  isKnown: boolean;
  toast: ConnectivityToast | null;
  showSyncingNotice: () => void;
  showCaughtUpNotice: () => void;
  showOfflineAction: (action: OfflineAction) => void;
  showErrorNotice: (message: string) => void;
  screenError: string | null;
  reportScreenError: (id: string, message: string | null) => void;
  dismissToast: () => void;
};

const TOAST_DISMISS_MS = 4000;

const OFFLINE_ACTION_MESSAGES: Record<OfflineAction, string> = {
  community_post: 'Reconnect to post or respond.',
  community_thread: 'Reconnect to open this conversation.',
  community_update: 'Reconnect to update Community content.',
  cook_together: 'Cook Together updates need an internet connection. Reconnect and try again.',
  dad_days_open: 'Activity websites need an internet connection. Reconnect and try again.',
  dad_days_search: 'Dad Days search needs an internet connection. Reconnect and try again.',
  dad_days_save: 'Reconnect to save this Dad Day.',
  dad_days_remove: 'Reconnect to remove this saved Dad Day.',
  weekly_challenge: 'Weekly Challenge updates need an internet connection. Reconnect and try again.',
  present_dad: 'Present Dad Mode needs an internet connection. Reconnect and try again.',
  ai_workout: 'Workout generation needs an internet connection. Reconnect and try again.',
  meal_plan: 'Meal planning needs an internet connection. Reconnect and try again.',
  milestone_update: 'Milestone updates need an internet connection. Reconnect and try again.',
  notification_settings: 'Notification settings need an internet connection. Reconnect and try again.',
  profile_photo: 'Profile photo updates need an internet connection. Reconnect and try again.',

  therapist_booking: 'Therapist booking information needs an internet connection. Reconnect and try again.',
  workout_log: 'Workout logging needs an internet connection. Reconnect and try again.',
  subscriptions: 'Subscription purchases need an internet connection. Reconnect and try again.',
};

const NetworkContext = createContext<NetworkContextValue>({
  isOffline: false,
  isKnown: false,
  toast: null,
  showSyncingNotice: () => undefined,
  showCaughtUpNotice: () => undefined,
  showOfflineAction: () => undefined,
  showErrorNotice: () => undefined,
  screenError: null,
  reportScreenError: () => undefined,
  dismissToast: () => undefined,
});

function offlineFrom(state: NetInfoState | null) {
  return state?.isConnected === false || state?.isInternetReachable === false;
}

export function NetworkProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<NetInfoState | null>(null);
  const [toast, setToast] = useState<ConnectivityToast | null>(null);
  const [screenErrors, setScreenErrors] = useState<Record<string, string>>({});
  const toastId = useRef(0);
  const dismissTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isOffline = offlineFrom(state);

  useEffect(() => {
    // NetInfo sends the initial state. A second cached fetch can overwrite a newer event.
    const unsubscribe = NetInfo.addEventListener(setState);
    const foreground = AppState.addEventListener('change', status => {
      if (status === 'active') void NetInfo.refresh().catch(() => undefined);
    });
    return () => {
      foreground.remove();
      unsubscribe();
    };
  }, []);

  useEffect(() => () => {
    if (dismissTimer.current) clearTimeout(dismissTimer.current);
  }, []);

  const clearDismissTimer = useCallback(() => {
    if (dismissTimer.current) {
      clearTimeout(dismissTimer.current);
      dismissTimer.current = null;
    }
  }, []);

  const dismissToast = useCallback(() => {
    clearDismissTimer();
    setToast(null);
  }, [clearDismissTimer]);

  const showToast = useCallback((message: string, tone: ConnectivityToast['tone']) => {
    clearDismissTimer();
    const id = ++toastId.current;
    setToast({ id, message, tone });
    dismissTimer.current = setTimeout(() => {
      setToast((current) => current?.id === id ? null : current);
      dismissTimer.current = null;
    }, TOAST_DISMISS_MS);
  }, [clearDismissTimer]);

  // A connectivity change makes any pending failure notice stale.
  useEffect(() => {
    setToast((current) => current && current.tone !== 'online' ? null : current);
  }, [isOffline]);

  const showSyncingNotice = useCallback(() => {
    showToast('Back online — syncing changes…', 'online');
  }, [showToast]);
  const showCaughtUpNotice = useCallback(() => {
    showToast('All caught up', 'online');
  }, [showToast]);
  const showOfflineAction = useCallback((action: OfflineAction) => {
    showToast(OFFLINE_ACTION_MESSAGES[action], 'neutral');
  }, [showToast]);
  const showErrorNotice = useCallback((message: string) => {
    showToast(message, 'error');
  }, [showToast]);
  const reportScreenError = useCallback((id: string, message: string | null) => {
    setScreenErrors((current) => {
      const next = { ...current };
      if (message) next[id] = message;
      else delete next[id];
      return next;
    });
  }, []);
  const screenError = Object.values(screenErrors)[0] ?? null;

  const value = useMemo(() => ({
    isOffline,
    isKnown: state !== null,
    toast,
    screenError,
    showSyncingNotice,
    showCaughtUpNotice,
    showOfflineAction,
    showErrorNotice,
    reportScreenError,
    dismissToast,
  }), [dismissToast, isOffline, reportScreenError, screenError, showCaughtUpNotice, showErrorNotice, showOfflineAction, showSyncingNotice, state, toast]);

  return <NetworkContext.Provider value={value}>{children}</NetworkContext.Provider>;
}

export function useNetworkStatus() {
  return useContext(NetworkContext);
}
