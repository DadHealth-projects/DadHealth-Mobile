import ButtonLoadingLine from './ui/ButtonLoadingLine';
import React, { createContext, useEffect, useRef, useState } from 'react';
import { Alert, Modal, Platform, View, Text, Pressable } from 'react-native';
import { Feather } from '@expo/vector-icons';

import { useAuth } from '../contexts/AuthContext';
import { getBiometricLabel } from '../lib/biometric';
import { colors } from '../theme';

export const BiometricPresentationContext = createContext({
  presented: false,
  setDashboardBusy: (_busy: boolean) => {},
});

export default function BiometricEnrollmentModal({ visible, onShow, onDismiss }: {
  visible: boolean;
  onShow: () => void;
  onDismiss: () => void;
}) {
  const { completeBiometricEnrollment } = useAuth();
  const [label, setLabel] = useState('Biometrics');
  const [activeAction, setActiveAction] =
    useState<'enable' | 'skip' | null>(null);
  const busy = activeAction !== null;

  const active = useRef(visible);
  const resolving = useRef(false);
  useEffect(() => {
    active.current = visible;
    return () => { active.current = false; };
  }, [visible]);

  useEffect(() => {
    void getBiometricLabel().then(value => {
      if (active.current) setLabel(value);
    }).catch(() => {});
  }, []);

  // Android removes the dialog on the hidden commit and has no native onDismiss.
  useEffect(() => {
    if (!visible && Platform.OS !== 'ios') onDismiss();
  }, [visible, onDismiss]);

  const resolve = async (enable: boolean) => {
    if (!visible || !active.current || resolving.current) return;
    resolving.current = true;
    setActiveAction(enable ? 'enable' : 'skip');
    try {
      const result = await completeBiometricEnrollment(enable);
      if (active.current && result.error) Alert.alert(`${label} login`, result.error);
    } catch {
      if (active.current) Alert.alert(`${label} login`, `${label} login could not be enabled. Please try again.`);
    } finally {
      resolving.current = false;
      if (active.current) setActiveAction(null);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType={Platform.OS === 'ios' ? 'fade' : 'none'}
      onShow={onShow}
      onDismiss={onDismiss}
      onRequestClose={() => resolve(false)}
    >
      <View className="flex-1 bg-black/70 items-center justify-center px-[20px]">
        <View style={{ borderCurve: 'continuous' }} className="w-full rounded-[28px] border border-track bg-surface p-[24px] gap-sm">
          <View className="h-[64px] w-[64px] rounded-full bg-olive-tint items-center justify-center self-center mb-sm">
            <Feather name="unlock" size={28} color={colors.lime} />
          </View>

          <Text accessibilityRole="header" className="font-heading text-white text-[30px] leading-[33px] uppercase text-center">
            {`Use ${label} to sign in next time?`}
          </Text>
          <Text className="font-body text-subtle text-[15px] leading-[22px] text-center">
            {`Skip typing your password - unlock Dad Health with ${label}. You can turn this off in Privacy & Security.`}
          </Text>

          <Pressable
            onPress={() => resolve(true)}
            disabled={busy}
            accessibilityRole="button"
            accessibilityState={{ disabled: busy, busy: activeAction === 'enable' }}
            className="min-h-[48px] bg-lime rounded-full px-lg py-[12px] items-center justify-center mt-md active:opacity-85 disabled:opacity-60"
          >
            <Text className="font-heading-bold text-dark text-[15px] tracking-[2px] uppercase text-center">
        {activeAction === 'enable' ? 'Please wait…' : `Enable ${label}`}
      </Text>
            {activeAction === 'enable' ? <ButtonLoadingLine color="#101010" /> : null}
          </Pressable>

          <Pressable
            onPress={() => resolve(false)}
            disabled={busy}
            accessibilityRole="button"
            accessibilityState={{ disabled: busy, busy: activeAction === 'skip' }}
            className="min-h-[48px] px-lg items-center justify-center active:opacity-70 disabled:opacity-60"
          >
            <Text className="font-heading-bold text-subtle text-[14px] tracking-[1.5px] uppercase">
              {activeAction === 'skip' ? 'Please wait…' : 'Not Now'}
            </Text>
            {activeAction === 'skip' ? <ButtonLoadingLine color={colors.textSecondary} /> : null}
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}
