import { useNotificationPresentation } from '../contexts/NotificationInboxContext';
import React, { useCallback } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import AppTopBar from './AppTopBar';
import type { DashboardSection } from './AccountSheet';
import GlobalErrorToastReporter from './GlobalErrorToastReporter';
import { useNetworkStatus } from '../contexts/NetworkContext';
import { colors } from '../theme';
import { useTabBarClearance } from '../navigation/tabBarLayout';

type PillarScreenProps = {
  scrollRef?: React.Ref<React.ElementRef<typeof ScrollView>>;
  onScroll?: React.ComponentProps<typeof ScrollView>['onScroll'];
  /** Rendered instead of `children` on the first load (skeleton standard). */
  loading?: boolean;
  skeleton?: React.ReactNode;
  refreshing?: boolean;
  /** Retained for compatibility; refreshes always preserve content. */
  preserveContentOnRefresh?: boolean;
  onRefresh?: () => void;
  error?: string | null;
  errorMessage: string;
  dashboardSection?: DashboardSection;
  ringsActions?: boolean;
  onSelectDashboardSection?: (section: DashboardSection) => void;
  children: React.ReactNode;
};

/**
 * Shared shell for the pillar tabs (Fit · Mind · Bond · Squad): safe area,
 * account button, pull-to-refresh, skeleton-first loading and the mockups'
 * 24px gutters / 32px section rhythm. Screens supply only their content.
 */
export default function PillarScreen({
  scrollRef,
  onScroll,
  loading = false,
  skeleton,
  refreshing = false,
  onRefresh,
  error = null,
  errorMessage,
  dashboardSection,
  ringsActions = false,
  onSelectDashboardSection,
  children,
}: PillarScreenProps) {
  const { dismissToast } = useNetworkStatus();
  const bottomClearance = useTabBarClearance();

  // A pull-to-refresh makes the previous failure notice stale.
  const handleRefresh = useCallback(() => {
    if (!onRefresh) return;
    dismissToast();
    onRefresh();
  }, [dismissToast, onRefresh]);

  const showSkeleton = loading;
  useNotificationPresentation(!showSkeleton && !error, !showSkeleton && Boolean(error));

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.dark }}>
      <ScrollView
        ref={scrollRef}
        onScroll={onScroll}
        scrollEventThrottle={onScroll ? 16 : undefined}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerClassName={dashboardSection ? 'px-[20px] pt-md gap-[20px]' : 'px-lg pt-lg gap-xl'}
        contentContainerStyle={{ paddingBottom: bottomClearance }}
        refreshControl={
          onRefresh ? (
            <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={colors.lime} colors={[colors.lime]} progressBackgroundColor={colors.dark} progressViewOffset={64} />
          ) : undefined
        }
      >
        <AppTopBar showNotifications
          variant={dashboardSection ? 'rings' : 'default'}
          actionVariant={ringsActions || dashboardSection ? 'rings' : 'default'}
          showNavigation={Boolean(dashboardSection)}
          showBrand
          brandAlign="center"
          activeSection={dashboardSection}
          onSelectSection={onSelectDashboardSection}
        />

        <GlobalErrorToastReporter message={error ? errorMessage : null} />

        <View key={showSkeleton ? 'skeleton' : 'content'} className={dashboardSection ? 'gap-[16px]' : 'gap-xl'}>
          {showSkeleton && skeleton ? skeleton : children}
        </View>
      </ScrollView>

    </SafeAreaView>
  );
}
