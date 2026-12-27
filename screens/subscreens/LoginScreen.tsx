import MessageModal from '../../components/ui/MessageModal';
import ButtonLoadingLine from '../../components/ui/ButtonLoadingLine';
import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  type TextInputInstance,
  Pressable,

  Keyboard,
  Platform,
  ScrollView,
  KeyboardAvoidingView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather, Ionicons } from '@expo/vector-icons';

import { useAuth } from '../../contexts/AuthContext';
import { supabase } from '../../lib/supabase';
import {
  biometricLogin,
  getBiometricLabel,
  hasBiometricCredentials,
  isBiometricAvailable,
} from '../../lib/biometric';
import { isAppleAuthAvailable, signInWithApple, signInWithGoogle } from '../../lib/oauth';
import { colors } from '../../theme';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { AppStackParamList } from '../../navigation/AppNavigator';

type LoadingKind =
  | 'in'
  | 'bio'
  | 'apple'
  | 'google'
  | 'signup'
  | 'reset'
  | 'resend';

/**
 * A provider / biometric sign-in button. Shares one outline style so Face ID,
 * Apple and Google read as one group above the email form.
 */
function AuthProviderButton({
  icon,
  label,
  onPress,
  disabled,
  loading,
}: {
  icon: React.ReactNode;
  label: string;
  onPress: () => void;
  disabled: boolean;
  loading: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled, busy: loading }}
      className="flex-row items-center justify-center bg-surface border border-track rounded-[20px] active:opacity-70 disabled:opacity-60"
      style={{ minHeight: 56, paddingHorizontal: 20, paddingVertical: 16, gap: 12 }}
    >
      {icon}
      <Text className="font-heading-semibold text-white uppercase" style={{ flexShrink: 1, fontSize: 14, lineHeight: 20, textAlign: 'center', letterSpacing: 0.5 }}>
        {loading ? 'Signing in…' : label}
      </Text>
      {loading ? <ButtonLoadingLine color="#FFFFFF" /> : null}
    </Pressable>
  );
}

export default function LoginScreen() {
  const {
  signIn,
  signUp,
  resetPassword,
} = useAuth();
  const navigation = useNavigation<any>();

  const route = useRoute<RouteProp<AppStackParamList, 'Login'>>();
  const [isCreatingAccount, setIsCreatingAccount] = useState(route.params?.mode === 'signup');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resendUntil, setResendUntil] = useState(0);
  const [resendSeconds, setResendSeconds] = useState(0);
  const resendUntilRef = useRef(0);

  useEffect(() => {
    const update = () => {
      setResendSeconds(
        Math.max(0, Math.ceil((resendUntil - Date.now()) / 1000))
      );
    };

    update();

    if (resendUntil <= Date.now()) return;

    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [resendUntil]);
  const authRequestActive = useRef(false);
  const resetEmail = useRef<string | null>(email);
  useEffect(() => {
    resetEmail.current = email;
    return () => { resetEmail.current = null; };
  }, [email]);
  const passwordInputRef = useRef<TextInputInstance>(null);

  const [loading, setLoading] = useState<null | LoadingKind>(null);
  const [error, setError] = useState<string | null>(null);
  const [validation, setValidation] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const [bioLabel, setBioLabel] = useState('Biometrics');
  const [bioEnabled, setBioEnabled] = useState(false);
  const [appleEnabled, setAppleEnabled] = useState(false);

  useEffect(() => {
    let active = true;

    (async () => {
      const [available, hasCreds, label, apple] = await Promise.all([
        isBiometricAvailable().catch(() => false),
        hasBiometricCredentials().catch(() => false),
        getBiometricLabel().catch(() => 'Biometrics'),
        isAppleAuthAvailable().catch(() => false),
      ]);

      if (!active) return;

      setBioEnabled(available && hasCreds);
      setBioLabel(label);
      setAppleEnabled(apple);
    })();

    return () => {
      active = false;
    };
  }, []);

  // Clear previous messages as soon as the user edits the form.
  useEffect(() => {
    if (error) setError(null);
    setValidation(null);
    if (info) setInfo(null);
  }, [email, password, fullName]);

  const validateEmail = (): boolean => {
    const address = email.trim();

    if (!address) {
      setEmailError('Please enter your email address.');
      return false;
    }

    if (
      address.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)
    ) {
      setEmailError('Please enter a valid email address.');
      return false;
    }

    setEmailError(null);
    return true;
  };

  const validate = (registration = false): boolean => {
    if (!validateEmail()) return false;

    if (password.length === 0) {
      setValidation('Please enter your password.');
      return false;
    }

    if (registration && Array.from(password).length < 15) {
      setValidation('Use at least 15 characters for your password.');
      return false;
    }

    return true;
  };

  const beginRequest = (kind: LoadingKind): boolean => {
    if (authRequestActive.current) return false;
    authRequestActive.current = true;
    setError(null);
    setValidation(null);
    setInfo(null);
    setShowPassword(false);
    setLoading(kind);
    return true;
  };

  const finishRequest = () => {
    authRequestActive.current = false;
    setLoading(null);
  };

  const handleSignIn = async () => {
    if (!validate()) return;

    if (!beginRequest('in')) return;

    try {
      const { error } = await signIn(email, password);

      if (error) {
        setError(error);
        return;
      }

      if (navigation.canGoBack()) navigation.goBack();
    } catch {
      setError('Something went wrong. Please try again.');
    } finally {
      finishRequest();
    }
  };

  const handleBiometric = async () => {
    if (!beginRequest('bio')) return;

    try {
      const result = await biometricLogin();

      if (!result.success) {
        setError(result.error ?? 'Biometric login failed.');
        return;
      }

      if (navigation.canGoBack()) navigation.goBack();
    } catch {
      setError('Something went wrong. Please try again.');
    } finally {
      finishRequest();
    }
  };

  const handleApple = async () => {
    if (!beginRequest('apple')) return;

    try {
      const { error, cancelled } = await signInWithApple();
      if (cancelled) return;

      if (error) {
        setError(error);
        return;
      }

      if (navigation.canGoBack()) navigation.goBack();
    } catch {
      setError('Something went wrong. Please try again.');
    } finally {
      finishRequest();
    }
  };

  const handleGoogle = async () => {
    if (!beginRequest('google')) return;

    try {
      const { error, cancelled } = await signInWithGoogle();
      if (cancelled) return;

      if (error) {
        setError(error);
        return;
      }

      if (navigation.canGoBack()) navigation.goBack();
    } catch {
      setError('Something went wrong. Please try again.');
    } finally {
      finishRequest();
    }
  };

  const handleForgotPassword = async () => {
  if (!validateEmail()) return;
  if (!beginRequest('reset')) return;

  try {
    const { error: err } = await resetPassword(email);
    if (resetEmail.current !== email) return;

    if (err) {
      setError(err);
      return;
    }

    setInfo("If an account exists with this email, we'll send password reset instructions.");
  } catch {
    if (resetEmail.current === email) setError('Couldn’t send the reset link. Try again.');
  } finally {
    if (resetEmail.current !== null) finishRequest();
  }
};

  const startResendCooldown = () => {
    const until = Date.now() + 60000;
    resendUntilRef.current = until;
    setResendUntil(until);
    setResendSeconds(60);
  };

  const handleResendVerification = async () => {
    if (Date.now() < resendUntilRef.current) return;
    if (!validateEmail()) return;
    if (!beginRequest('resend')) return;

    startResendCooldown();

    try {
      const { error: resendError } = await supabase.auth.resend({
        type: 'signup',
        email: email.trim(),
      });

      if (resendError?.status === 429) {
        setError('Too many requests. Please wait and try again.');
        return;
      }

      if (
        resendError?.name === 'AuthRetryableFetchError' ||
        (resendError?.status ?? 0) >= 500
      ) {
        setError('Unable to send email right now. Please try again later.');
        return;
      }

      setInfo(
        'If your email needs verification, check your inbox and spam folder for instructions.'
      );
    } catch {
      setError('Unable to process your request. Please try again.');
    } finally {
      finishRequest();
    }
  };

  const handleCreateAccount = async () => {
  if (!fullName.trim()) {
    setValidation('Enter your name.');
    return;
  }
  if (!validate(true)) return;
  if (!beginRequest('signup')) return;

  try {
    const { error: err, authenticated } = await signUp(email, password, fullName.trim());

    if (err) {
      setError(err);
      return;
    }

    if (authenticated) {
      if (navigation.canGoBack()) navigation.goBack();
      return;
    }

    startResendCooldown();
    setInfo('Check your email for instructions to continue.');
  } catch {
    setError('Something went wrong. Please try again.');
  } finally {
    finishRequest();
  }
};

  const busy = loading !== null;

  const switchAuthMode = () => {
    if (authRequestActive.current) return;
    setShowPassword(false);
    Keyboard.dismiss();
    setError(null);
    setValidation(null);
    setInfo(null);
    setPassword('');
    setEmailError(null);
    setIsCreatingAccount(previous => !previous);
  };

  const handleSubmit = () => {
    if (authRequestActive.current) return;
    void (isCreatingAccount ? handleCreateAccount() : handleSignIn());
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.dark }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'android' ? 'height' : undefined}
        enabled={Platform.OS === 'android'}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="none"
          automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
          style={{ flex: 1 }}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 24 }}
        >
          {/* Close (X) — dismisses the modal, returning to where it was opened. */}
          {navigation.canGoBack() ? <View className="flex-row justify-end mb-lg">
            <Pressable
              onPress={() => {
                if (!authRequestActive.current && navigation.canGoBack()) {
                  navigation.goBack();
                }
              }}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel="Close login"
              hitSlop={8}
              className="h-[44px] w-[44px] rounded-full bg-surface-raised border border-track items-center justify-center"
            >
              <Feather name="x" size={20} color={colors.text} />
            </Pressable>
          </View> : null}

          {/* Header */}
          <View style={{ marginBottom: 28, gap: 10 }}>
            <View style={{ gap: 10 }}>
              <Text className="font-heading-bold text-lime uppercase" style={{ fontSize: 13, lineHeight: 20, letterSpacing: 2 }}>Dad Health</Text>

              <Text className="font-heading-bold text-white uppercase" style={{ fontSize: 32, lineHeight: 38 }}>
                {isCreatingAccount ? 'Create Account' : 'Welcome Back'}
              </Text>
            </View>


            <Text className="font-body text-muted-text" style={{ fontSize: 15, lineHeight: 23 }}>
              {isCreatingAccount
                ? 'Create your account and start your health journey.'
                : 'Continue your health journey.'}
            </Text>
          </View>

          {/* Continue with — biometric + social providers */}
          <View className="gap-md">
            {!isCreatingAccount && bioEnabled && (
              <AuthProviderButton
                icon={<Feather name="unlock" size={18} color={colors.text} />}
                label={`Continue with ${bioLabel}`}
                onPress={handleBiometric}
                disabled={busy}
                loading={loading === 'bio'}
              />
            )}

            {appleEnabled && (
              <AuthProviderButton
                icon={<Ionicons name="logo-apple" size={20} color={colors.text} />}
                label="Continue with Apple"
                onPress={handleApple}
                disabled={busy}
                loading={loading === 'apple'}
              />
            )}

            <AuthProviderButton
              icon={<Ionicons name="logo-google" size={18} color={colors.text} />}
              label="Continue with Google"
              onPress={handleGoogle}
              disabled={busy}
              loading={loading === 'google'}
            />
          </View>

          {/* OR divider */}
          <View className="flex-row items-center gap-md my-xl">
            <View className="flex-1 h-[1px] bg-border" />
            <Text className="font-heading-semibold text-muted-text text-[12px] tracking-label uppercase">
              Or
            </Text>
            <View className="flex-1 h-[1px] bg-border" />
          </View>

          {/* Name - registration only */}
          {isCreatingAccount && (
            <>
              <Text className="font-heading-semibold text-lime uppercase" style={{ fontSize: 12, lineHeight: 18, letterSpacing: 1.5, marginBottom: 10 }}>
                Full Name
              </Text>
              <TextInput
                value={fullName}
                onChangeText={setFullName}
                placeholder="Enter your name"
                placeholderTextColor={colors.tertiaryText}
                autoCapitalize="words"
                textContentType="name"
                editable={!busy}
                className="bg-surface border border-track rounded-[20px] text-white font-body focus:border-lime"
              style={{ minHeight: 58, paddingHorizontal: 16, paddingVertical: 14, fontSize: 16, marginBottom: 20 }}
              />
            </>
          )}

          {/* Email */}
          <Text className="font-heading-semibold text-lime uppercase" style={{ fontSize: 12, lineHeight: 18, letterSpacing: 1.5, marginBottom: 10 }}>
            Email
          </Text>

          <TextInput
            value={email}
            onChangeText={value => {
              setEmail(value);
              setEmailError(null);
            }}
            onBlur={() => {
              if (email.trim()) validateEmail();
            }}
            placeholder="you@example.com"
            placeholderTextColor={colors.tertiaryText}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            textContentType={Platform.OS === 'ios' ? 'username' : undefined}
            autoComplete={Platform.OS === 'android' ? 'username' : undefined}
            returnKeyType="next"
            onSubmitEditing={() => {
              if (validateEmail()) passwordInputRef.current?.focus();
            }}
            editable={!busy}
            className="bg-surface border border-track rounded-[20px] text-white font-body focus:border-lime"
              style={{ minHeight: 58, paddingHorizontal: 16, paddingVertical: 14, fontSize: 16, marginBottom: 20 }}
          />

          {emailError && (
            <Text
              accessibilityLiveRegion="polite"
              className="font-body text-[#F87171] text-[13px] leading-[18px] mb-md"
            >
              {emailError}
            </Text>
          )}

          {/* Password */}
          <Text className="font-heading-semibold text-lime uppercase" style={{ fontSize: 12, lineHeight: 18, letterSpacing: 1.5, marginBottom: 10 }}>
            {isCreatingAccount ? 'Create Password' : 'Password'}
          </Text>

          <View className="flex-row items-center bg-surface border border-track rounded-[20px]" style={{ minHeight: 58, paddingRight: 6 }}>
            <TextInput
              ref={passwordInputRef}
              value={password}
              onChangeText={setPassword}
              placeholder="Enter password"
              placeholderTextColor={colors.tertiaryText}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              textContentType={Platform.OS === 'ios'
                ? (isCreatingAccount ? 'newPassword' : 'password')
                : undefined}
              autoComplete={Platform.OS === 'android'
                ? (isCreatingAccount ? 'new-password' : 'current-password')
                : undefined}
              accessibilityLabel={isCreatingAccount ? 'Create password' : 'Password'}
              returnKeyType="done"
              onSubmitEditing={() => { Keyboard.dismiss(); handleSubmit(); }}
              editable={!busy}
              className="flex-1 text-white font-body" style={{ minWidth: 0, minHeight: 56, paddingHorizontal: 16, paddingVertical: 14, fontSize: 16 }}
            />
            <Pressable
              onPress={() => setShowPassword(previous => !previous)}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
              className="h-[44px] w-[44px] rounded-full bg-surface-raised items-center justify-center"
            >
              <Feather
                name={showPassword ? 'eye-off' : 'eye'}
                size={20}
                color={colors.text}
              />
            </Pressable>
          </View>



          <Pressable
            onPress={handleResendVerification}
            disabled={busy || resendSeconds > 0}
            accessibilityRole="button"
            accessibilityLabel="Resend verification email"
            className="py-sm"
          >
            <Text className="font-body text-muted-text text-[13px] text-right">
              {loading === 'resend'
                ? 'Sending...'
                : resendSeconds > 0
                  ? `Resend verification email in ${resendSeconds}s`
                  : 'Resend verification email'}
            </Text>
          </Pressable>

          {/* Forgot Password */}
          {!isCreatingAccount && (
          <View className="flex-row justify-end mt-sm">
            <Pressable onPress={handleForgotPassword} disabled={busy} hitSlop={8}>
              <Text className="font-heading-semibold text-lime text-[12px] tracking-[0.5px] uppercase">
                Forgot Password?
              </Text>
            </Pressable>
          </View>
          )}

          {validation && (
            <Text accessibilityLiveRegion="polite" accessibilityRole="alert" className="font-body text-[#F87171]" style={{ fontSize: 14, lineHeight: 22, marginTop: 12 }}>
              {validation}
            </Text>
          )}
          <MessageModal title={error ? 'Account access' : 'Check your email'} message={error || info}
            onDismissed={() => { setError(null); setInfo(null); }} />

          {/* Sign In */}
          <Pressable
            onPress={handleSubmit}
            disabled={busy}
            accessibilityRole="button"
            accessibilityState={{ disabled: busy, busy: loading === 'in' || loading === 'signup' }}
            className="bg-lime rounded-[20px] items-center justify-center active:bg-lime-hover active:opacity-90 disabled:opacity-60"
              style={{ minHeight: 58, paddingHorizontal: 20, paddingVertical: 16, marginTop: 24 }}
          >
            <Text className="font-heading-bold text-dark text-[15px] tracking-[1px] uppercase text-center">
        {loading === 'signup' ? 'Creating account…' : loading === 'in' ? 'Signing in…' : isCreatingAccount ? 'Create Account' : 'Sign In'}
      </Text>
            {loading === 'in' || loading === 'signup' ? <ButtonLoadingLine color="#101010" /> : null}
          </Pressable>

          {/* Switch authentication mode */}
          <View className="flex-row flex-wrap items-center justify-center gap-sm mt-lg">
            <Text className="font-body text-muted-text text-[14px]">
              {isCreatingAccount ? 'Already have an account?' : 'New here?'}
            </Text>
            <Pressable onPress={switchAuthMode} disabled={busy} hitSlop={8}>
              <Text className="font-heading-semibold text-lime text-[14px] tracking-[0.5px] uppercase">
                {isCreatingAccount ? 'Sign In' : 'Create Account'}
              </Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
