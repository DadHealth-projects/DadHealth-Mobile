import React from 'react';
import { Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useNetworkStatus } from '../contexts/NetworkContext';
import { colors } from '../theme';
import { TAB_BAR_FAB_GAP, TAB_BAR_FAB_SIZE, TAB_BAR_HEIGHT } from '../navigation/tabBarLayout';

/**
 * Clears the floating tab bar and the Log button (plus the bar's 12pt minimum bottom
 * offset) so an error never sits on top of navigation.
 */
const TAB_BAR_CLEARANCE = TAB_BAR_HEIGHT + TAB_BAR_FAB_GAP + TAB_BAR_FAB_SIZE + 24;

/**
 * Feature and screen errors, shown in the screen at the bottom. Connectivity
 * notices keep the separate top toast (`GlobalConnectivityToast`).
 */
export default function ScreenErrorBanner() {
  const { screenError } = useNetworkStatus();
  const insets = useSafeAreaInsets();

  if (!screenError) return null;

  return (
    <View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
      style={{ bottom: insets.bottom + TAB_BAR_CLEARANCE, zIndex: 900, elevation: 10 }}
      className="absolute inset-x-[20px] items-center"
    >
      <View style={{ borderCurve: 'continuous' }} className="w-full max-w-[520px] flex-row items-start gap-sm rounded-[20px] border border-danger/30 bg-danger-tint px-md py-[12px]">
        <Feather name="alert-circle" size={16} color={colors.danger} />
        <Text className="flex-1 font-body text-white text-[14px] leading-[19px]">{screenError}</Text>
      </View>
    </View>
  );
}
