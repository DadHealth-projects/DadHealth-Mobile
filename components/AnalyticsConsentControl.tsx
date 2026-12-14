import React, { useEffect, useRef, useState } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import { getAnalyticsConsentStatus, setAnalyticsConsent } from '../lib/analytics';
import type { AppStackParamList } from '../navigation/AppNavigator';
import { colors } from '../theme';

/**
 * The saved choice is reported truthfully. When this build has analytics switched
 * off (EXPO_PUBLIC_ANALYTICS_ENABLED not 'true'), a saved "on" is not a failure:
 * nothing is collected until analytics is enabled, so say that instead of an error.
 */
export function consentMessage(granted: boolean, saved: boolean, ready: boolean, enabled: boolean): string {
  if (saved !== granted) return 'We couldn’t save your analytics choice.';
  if (!saved || ready) return '';
  return enabled ? 'We couldn’t turn this on right now. Please try again later.'
    : 'Your choice is saved. Sharing starts when analytics is switched on in a future update.';
}

/** Consent belongs to this account on this device, never to the next login. */
export default function AnalyticsConsentControl({ owner, onGranted, card = false }: { owner: string | undefined; onGranted?: () => void; card?: boolean }) {
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  const [state, setState] = useState({ owner, granted: false, busy: true, error: '' });
  const current = useRef(owner); current.current = owner;
  const lock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    let alive = true;
    mounted.current = true;
    setState({ owner, granted: false, busy: true, error: '' });
    void getAnalyticsConsentStatus(owner ?? null).then(({ granted, ready, enabled }) => {
      if (alive && current.current === owner) setState({ owner, granted, busy: false, error: consentMessage(granted, granted, ready, enabled) });
    }).catch(() => {
      if (alive && current.current === owner) setState({ owner, granted: false, busy: false, error: 'We couldn’t read your analytics choice.' });
    });
    return () => { alive = false; mounted.current = false; };
  }, [owner]);
  async function change(granted: boolean) {
    if (lock.current) return;
    lock.current = true;
    setState(s => ({ ...s, busy: true, error: '' }));
    try {
      await setAnalyticsConsent(owner ?? null, granted ? 'granted' : 'denied');
      const { granted: saved, ready, enabled } = await getAnalyticsConsentStatus(owner ?? null);
      if (mounted.current && current.current === owner) setState({ owner, granted: saved, busy: false,
        error: consentMessage(granted, saved, ready, enabled) });
      if (mounted.current && current.current === owner && granted && saved && ready) onGranted?.();
    } catch {
      if (mounted.current && current.current === owner) setState(s => ({ ...s, busy: false, error: 'We couldn’t save your analytics choice.' }));
    } finally { lock.current = false; }
  }
  return <View style={card ? { borderCurve: 'continuous' } : undefined} className={card ? "gap-xs rounded-[24px] bg-surface p-[20px]" : "gap-xs py-[12px]"}>
    <View className="flex-row items-center gap-md min-h-[48px]">
      <Text className="flex-1 font-heading text-white text-[20px] leading-[24px] uppercase">Help improve Dad Health</Text>
      <Switch accessibilityLabel="Help improve Dad Health" value={state.owner === owner && state.granted}
        disabled={state.owner !== owner || state.busy} onValueChange={value => void change(value)}
        trackColor={{ false: colors.track, true: colors.lime }} ios_backgroundColor={colors.track} />
    </View>
    <Text className="font-body text-subtle text-[14px] leading-[20px]">Allow optional usage analytics to help us improve the app. We don’t include your Journal entries or other written content.</Text>
    <Pressable accessibilityRole="link" onPress={() => navigation.navigate('TermsPrivacy')} className="min-h-[44px] self-start justify-center active:opacity-70">
      <Text className="font-body-semibold text-lime text-[14px]">Privacy policy</Text>
    </Pressable>
  </View>;
}
