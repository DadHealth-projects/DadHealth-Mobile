import React from 'react';
import { Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useNetworkStatus } from '../contexts/NetworkContext';
import { colors } from '../theme';

/**
 * Floating top-centred popup for connectivity and short-lived request notices.
 * Offline state stays visible until connectivity returns; form errors stay inline.
 */
export default function GlobalConnectivityToast() {
  const { toast, isOffline } = useNetworkStatus();
  const insets = useSafeAreaInsets();

  const message = isOffline
    ? toast && toast.tone !== 'online' ? toast.message : "You're offline."
    : toast?.message ?? null;
  if (!message) return null;

  const tone = toast?.tone ?? 'neutral';
  const icon = tone === 'online' ? 'check-circle' : tone === 'error' ? 'alert-circle' : 'wifi-off';
  const accent = tone === 'error' ? colors.danger : colors.lime;
  const border = tone === 'error' ? 'border-danger/40' : 'border-track';

  return (
    <View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
      style={{
        position: 'absolute',
        top: insets.top + 8,
        left: 20,
        right: 20,
        zIndex: 1000,
        elevation: 12,
        alignItems: 'center',
        backgroundColor: 'transparent',
      }}
      className="items-center bg-transparent"
    >
      <View style={{ borderCurve: 'continuous', borderRadius: 22, maxWidth: 520, paddingHorizontal: 16, paddingVertical: 10, gap: 8 }} className={`flex-row items-center rounded-[18px] border bg-surface-raised ${border}`}>
        <Feather name={icon} size={16} color={accent} />
        <Text className="flex-shrink font-body text-white text-[14px] leading-[19px]">{message}</Text>
      </View>
    </View>
  );
}
