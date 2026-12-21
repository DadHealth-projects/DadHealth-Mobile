import { useContext } from 'react';
import { useWindowDimensions } from 'react-native';
import { BottomTabBarHeightContext } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** Rings floating tab bar geometry, shared by the bar and every tab's scroll padding. */
export const TAB_BAR_HEIGHT = 68;
export const TAB_BAR_FAB_SIZE = 56;
export const TAB_BAR_FAB_GAP = 14;
/** Tab labels cap their growth so the bar height stays predictable at large text sizes. */
export const TAB_LABEL_MAX_SCALE = 1.2;

export function tabBarBottomOffset(insetBottom: number) {
  return Math.max(insetBottom, 12);
}

/**
 * Bottom padding a tab's scroll content needs so its last item can scroll clear
 * of the floating bar and the Log button that sits above it.
 */
export function useTabBarClearance(showLog = true) {
  const measuredHeight = useContext(BottomTabBarHeightContext);
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const labelGrowth = Math.max(0, Math.min(fontScale, TAB_LABEL_MAX_SCALE) - 1) * 14;
  const minimumHeight = TAB_BAR_HEIGHT + labelGrowth + (showLog ? TAB_BAR_FAB_GAP + TAB_BAR_FAB_SIZE : 0);
  return tabBarBottomOffset(insets.bottom) + Math.max(measuredHeight ?? 0, minimumHeight) + 16;
}
