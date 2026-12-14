import ButtonLoadingLine from './ui/ButtonLoadingLine';
import React, { useEffect, useState } from 'react';
import { Alert, Modal, View, Text, Pressable } from 'react-native';
import { Feather } from '@expo/vector-icons';

import { useAuth } from '../contexts/AuthContext';
import { getBiometricLabel } from '../lib/biometric';
import { colors } from '../theme';

export default function BiometricEnrollmentModal() {
  const { pendingBiometricEnrollment, completeBiometricEnrollment } = useAuth();
  const [label, setLabel] = useState('Biometrics');
  const [activeAction, setActiveAction] =
    useState<'enable' | 'skip' | null>(null);
  const busy = activeAction !== null;

  useEffect(() => {
  let mounted = true;

  getBiometricLabel()
    .then((value) => {
      if (mounted) {
        setLabel(value);
      }
    })
    .catch(() => {});

  return () => {
    mounted = false;
  };
}, []);

  const visible = !!pendingBiometricEnrollment;

  const resolve = async (enable: boolean) => {
  if (busy) return;

  setActiveAction(enable ? 'enable' : 'skip');

  try {
    const result = await completeBiometricEnrollment(enable);
    if (result.error) Alert.alert(`${label} login`, result.error);
  } catch {
    Alert.alert(`${label} login`, `${label} login could not be enabled. Please try again.`);
  } finally {
    setActiveAction(null);
  }
};

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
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
