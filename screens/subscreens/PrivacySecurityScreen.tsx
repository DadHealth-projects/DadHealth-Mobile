import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useNavigation, type NavigationProp } from '@react-navigation/native';

import AnalyticsConsentControl from '../../components/AnalyticsConsentControl';
import BillingAnalyticsConsentControl from '../../components/BillingAnalyticsConsentControl';
import ListRow from '../../components/ui/ListRow';
import MessageModal from '../../components/ui/MessageModal';
import SectionLabel from '../../components/ui/SectionLabel';
import StackHeader from '../../components/ui/StackHeader';
import StackScreen from '../../components/ui/StackScreen';
import Surface from '../../components/ui/Surface';
import { useAuth } from '../../contexts/AuthContext';
import { disableBiometricLogin, getBiometricLabel, hasBiometricCredentials, isBiometricAvailable } from '../../lib/biometric';
import type { AppStackParamList } from '../../navigation/AppNavigator';
import { colors } from '../../theme';

export default function PrivacySecurityScreen() {
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  const { session, user, resetPassword } = useAuth();
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [biometricEnabled, setBiometricEnabled] = useState(false);
  const [biometricLabel, setBiometricLabel] = useState('Biometrics');
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);

  const [biometricError, setBiometricError] = useState(false);
  const [sending, setSending] = useState(false);
  const resetting = useRef(false);
  const checking = useRef(false);
  const owner = useRef(user?.id);
  const ownerId = user?.id;

  const checkBiometrics = useCallback(async () => {
    if (!ownerId || checking.current) return;
    checking.current = true;
    setLoading(true);
    setBiometricError(false);
    try {
      const [available, enabled, label] = await Promise.all([
        isBiometricAvailable(), hasBiometricCredentials(ownerId), getBiometricLabel(),
      ]);
      if (owner.current !== ownerId) return;
      setBiometricAvailable(available);
      setBiometricEnabled(enabled);
      setBiometricLabel(label);
    } catch {
      if (owner.current === ownerId) setBiometricError(true);
    } finally {
      if (owner.current === ownerId) {
        checking.current = false;
        setLoading(false);
      }
    }
  }, [ownerId]);

  useEffect(() => {
    owner.current = ownerId;
    checking.current = resetting.current = false;
    setMessage(null);
    setSending(false);
    void checkBiometrics();
    return () => { owner.current = undefined; };
  }, [checkBiometrics, ownerId]);

  const disableBiometric = useCallback(() => {
    Alert.alert(`Turn off ${biometricLabel}?`, 'You will need your password the next time you log in.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Turn off', style: 'destructive', onPress: () => void (async () => {
        if (!ownerId || owner.current !== ownerId) return;
        if (!session?.access_token) {
          setMessage(`Your session ended before ${biometricLabel} login could be turned off. Sign in again and retry.`);
          return;
        }
        try {
          const result = await disableBiometricLogin(session.access_token);
          if (owner.current !== ownerId) return;
          if (result.success) {
            setBiometricEnabled(false);
            setMessage(`${biometricLabel} login turned off.`);
          } else {
            setMessage(result.error ?? `${biometricLabel} login could not be turned off. Please try again.`);
          }
        } catch {
          if (owner.current === ownerId) setMessage(`${biometricLabel} login could not be turned off. Please try again.`);
        }
      })() },
    ]);
  }, [biometricLabel, session?.access_token, ownerId]);

  const sendReset = useCallback(() => {
    if (!user?.email) { setMessage('Your account email is unavailable.'); return; }
    Alert.alert('Reset password?', `We will email a secure reset link to ${user.email}.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Send link', onPress: async () => {
        if (resetting.current || owner.current !== user.id) return;
        resetting.current = true;
        setMessage(null);
        setSending(true);
        try {
          const { error } = await resetPassword(user.email!);
          if (owner.current === user.id) setMessage(error ?? 'Check your inbox for a password reset link.');
        } catch {
          if (owner.current === user.id) setMessage('Couldn’t send the reset link. Try again.');
        } finally {
          if (owner.current === user.id) {
            resetting.current = false;
            setSending(false);
          }
        }
      } },
    ]);
  }, [resetPassword, user]);

  return (
    <StackScreen header={<StackHeader title="Privacy & security" meta="Settings" onBack={() => navigation.goBack()} />}>
      {!user ? (
        <Surface className="py-xs">
          <ListRow icon="log-in" title="Log in to continue" onPress={() => navigation.navigate('Login')} />
        </Surface>
      ) : (
        <Surface className="py-xs">
          {loading ? (
            <View accessibilityLabel="Loading security settings" accessibilityState={{ busy: true }} style={{ borderCurve: 'continuous' }} className="h-[150px] rounded-[24px] bg-surface" />
          ) : biometricError ? (
            <ListRow icon="refresh-cw" title="Retry biometrics" detail="Couldn’t check biometric login." onPress={checkBiometrics} />
          ) : (
            <View className="min-h-[72px] flex-row items-center gap-md py-[12px]">
              <View className={`h-[40px] w-[40px] items-center justify-center rounded-full ${biometricEnabled ? 'bg-olive-tint' : 'bg-surface-raised'}`}>
                <Feather name={biometricEnabled ? 'unlock' : 'lock'} size={19} color={biometricEnabled ? colors.lime : colors.textSecondary} />
              </View>
              <View className="flex-1 gap-[2px]">
                <Text className="font-heading text-white text-[20px] leading-[24px] uppercase">{biometricLabel} login</Text>
                <Text className="font-body text-subtle text-[14px] leading-[19px]">{!biometricAvailable ? 'Biometric login is not available on this device.' : biometricEnabled ? `Unlock Dad Health with ${biometricLabel}.` : `Sign in with your password once to enable ${biometricLabel}.`}</Text>
              </View>
              {biometricEnabled ? (
                <Pressable onPress={disableBiometric} accessibilityRole="button" accessibilityLabel={`Turn off ${biometricLabel} login`} className="min-h-[44px] justify-center rounded-full bg-danger-tint px-md active:opacity-75">
                  <Text className="font-heading-bold text-danger text-[13px] tracking-[1.5px] uppercase">Turn off</Text>
                </Pressable>
              ) : <Text className="font-body-semibold text-subtle text-[14px]">Off</Text>}
            </View>
          )}
          <ListRow divided icon="key" title="Reset password" disabled={sending} value={sending ? 'Sending…' : undefined} detail={user.email ?? undefined} onPress={sendReset} />
        </Surface>
      )}

      <Surface className="py-sm">
        <SectionLabel>Analytics</SectionLabel>
        <AnalyticsConsentControl key={user?.id} owner={user?.id} />
        {user ? (
          <View className="border-t border-track">
            <BillingAnalyticsConsentControl
              key={`billing-${user.id}`}
              owner={user.id}
            />
          </View>
        ) : null}
      </Surface>
      {message ? <MessageModal title="Privacy and security" message={message} onDismissed={() => setMessage(null)} /> : null}
    </StackScreen>
  );
}
