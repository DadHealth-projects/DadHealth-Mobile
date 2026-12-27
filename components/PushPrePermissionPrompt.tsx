import MessageModal from './ui/MessageModal';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Modal, Platform, Pressable, Text, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { Feather } from '@expo/vector-icons';

import { useAuth } from '../contexts/AuthContext';
import { requestPushPermission } from '../lib/pushNotifications';
import { supabase } from '../lib/supabase';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '../theme';
import PillButton from './ui/PillButton';
import SectionLabel from './ui/SectionLabel';

const PRE_PERMISSION_KEY = 'dadhealth_push_pre_permission_v1';

function prePermissionKey(userId: string) {
  return `${PRE_PERMISSION_KEY}.${userId}`;
}

export default function PushPrePermissionPrompt({ eligible, onPresentationChange, onAlreadyHandled }: { eligible: boolean; onAlreadyHandled?: (owner: string) => void; onPresentationChange: (shown: boolean) => void }) {
  const { user, onboardingComplete } = useAuth();
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const owner = useRef(user?.id); owner.current = user?.id;
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  useEffect(() => {
    let active = true;
    if (!user?.id || !onboardingComplete || !eligible) {
      setVisible(false);
      return () => { active = false; };
    }
    void SecureStore.getItemAsync(prePermissionKey(user.id)).then((state) => {
      if (!active) return;
      setVisible(state == null);
      if (state != null) onAlreadyHandled?.(user.id);
    }).catch(() => { if (active) setVisible(false); });
    return () => { active = false; };
  }, [eligible, onboardingComplete, user?.id, onAlreadyHandled]);

  // A storage lookup can resolve in the same render as a higher-priority sheet.
  const presented = visible && eligible;
  useLayoutEffect(() => {
    if (presented) onPresentationChange(true);
    else if (Platform.OS !== 'ios') onPresentationChange(false);
  }, [presented, onPresentationChange]);
  const close = () => setVisible(false);
  const decline = async () => {
    const id = user?.id;
    if (!id || busy) return;
    setBusy(true);
    try {
      await SecureStore.setItemAsync(prePermissionKey(id), 'declined');
      if (alive.current && owner.current === id) close();
    } catch { if (alive.current && owner.current === id) setError('Please try again.'); }
    finally { if (alive.current && owner.current === id) setBusy(false); }
  };
  const allow = async () => {
    const id = user?.id;
    if (!id || busy) return;
    setBusy(true); setError(null);
    try {
      const result = await requestPushPermission();
      if (!alive.current || owner.current !== id) return;
      if (!result.configured) { setError('Notifications are unavailable in this version of the app.'); return; }
      if (result.granted) {
  const session = await supabase.auth.getSession();

  if (
    !alive.current ||
    owner.current !== id ||
    session.error ||
    session.data.session?.user.id !== id
  ) {
    return;
  }

  const saved = await supabase
    .from('user_profile')
    .update({ push_notifications_enabled: true })
    .eq('user_id', id)
    .select('user_id')
    .single();

  if (saved.error) throw saved.error;
}

if (!alive.current || owner.current !== id) return;

await SecureStore.setItemAsync(
  prePermissionKey(id),
  result.granted ? 'accepted' : 'declined',
);

if (alive.current && owner.current === id) close();
    } catch { if (alive.current && owner.current === id) setError('Unable to save notification settings. Please try again.'); }
    finally { if (alive.current && owner.current === id) setBusy(false); }
  };

  return (
    <Modal onDismiss={() => onPresentationChange(false)} visible={presented} animationType={Platform.OS === 'ios' ? 'slide' : 'none'} presentationStyle="fullScreen" onRequestClose={() => void decline()}>
      <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: colors.dark }}>
        <View className="flex-1 justify-between px-[20px] pt-[64px] pb-lg">
          <View className="gap-md">
            <View className="h-[64px] w-[64px] items-center justify-center rounded-full bg-olive-tint">
              <Feather name="bell" size={28} color={colors.lime} />
            </View>
            <SectionLabel>Settings</SectionLabel>
            <Text accessibilityRole="header" className="font-heading text-white text-[44px] leading-[46px] uppercase">Push notifications</Text>
            <Text className="font-body text-subtle text-[17px] leading-[25px]">Get a daily check-in reminder and a few timely updates.</Text>
            <MessageModal title="Notifications" message={error} onDismissed={() => setError(null)} />
          </View>
          <View className="gap-sm">
            <PillButton label="Allow notifications" onPress={() => void allow()} loading={busy} />
            <Pressable onPress={() => void decline()} disabled={busy} accessibilityRole="button" accessibilityState={{ disabled: busy }} className="min-h-[48px] items-center justify-center active:opacity-70">
              <Text className="font-heading-bold text-subtle text-[14px] tracking-[1.5px] uppercase">Not now</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}
