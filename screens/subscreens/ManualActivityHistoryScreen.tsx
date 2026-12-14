import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useNavigation, useRoute, type NavigationProp, type RouteProp } from '@react-navigation/native';

import AppTopBar from '../../components/AppTopBar';
import PillButton from '../../components/ui/PillButton';
import ProLockedPreview from '../../components/ProLockedPreview';
import SkeletonBlock from '../../components/skeleton/SkeletonBlock';
import { useAuth } from '../../contexts/AuthContext';
import { useDashboard } from '../../hooks/useDashboard';
import { useEntitlement } from '../../hooks/useEntitlement';
import { useManualActivityHistory } from '../../hooks/useManualActivityHistory';
import { fetchProInsight } from '../../lib/proInsights';
import { subscribeManualActivityChanges, manualActivityLabel, type ManualActivityPillar } from '../../lib/manualActivities';
import { PRO_MOMENTS } from '../../lib/proMoments';
import { navigateToProSubscription } from '../../lib/proNavigation';
import type { AppStackParamList } from '../../navigation/AppNavigator';
import { colors } from '../../theme';

type TrendPoint = { week_start: string; mind_manual_points: number; body_manual_points: number; bond_manual_points: number };

function ActivityTrendChart({ values, labels, locked = false }: { values: number[]; labels: string[]; locked?: boolean }) {
  const maximum = Math.max(70, ...values.filter(Number.isFinite));

  return (
    <View className="w-full gap-md" accessible={locked} accessibilityLabel={locked ? 'Weekly manual activity trend preview' : undefined}>
      <View className="flex-row justify-between">
        <Text className="font-body text-muted-text text-[12px]">Week starting</Text>
        <Text className="font-body text-muted-text text-[12px]">Manual activity points</Text>
      </View>
      {labels.map((label, index) => {
        const value = Number.isFinite(values[index]) ? Math.max(0, values[index]) : 0;
        return (
          <View key={`${label}-${index}`} className="flex-row items-center gap-sm" accessible={!locked} accessibilityLabel={locked ? undefined : `Week starting ${label}: ${value} manual activity points`}>
            <Text className="w-[48px] font-body text-muted-text text-[14px]">{label}</Text>
            <View className="h-[14px] flex-1 overflow-hidden rounded-full bg-track">
              {!locked && value > 0 ? <View className="h-full rounded-full bg-lime" style={{ width: `${value / maximum * 100}%` }} /> : null}
            </View>
            <Text className="w-[48px] text-right font-body-semibold text-white text-[14px]">{locked ? '—' : `${Math.round(value)} pts`}</Text>
          </View>
        );
      })}
    </View>
  );
}

export default function ManualActivityHistoryScreen() {
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  const route = useRoute<RouteProp<AppStackParamList, 'ManualActivityHistory'>>();
  const { user } = useAuth();
  const { data, loading: dashboardLoading } = useDashboard(user?.id);
  const pillar: ManualActivityPillar = route.params.pillar;
  const {
    activities, loading, error, loaded, refresh
  } = useManualActivityHistory(user?.id, pillar);
  const entitlement = useEntitlement({
    isPro: data?.isPro ?? null,
    trialActive: data?.trialActive ?? null,
    loading: dashboardLoading,
  });
  const trendsAccess = entitlement.can('trends');
  const entitlementKnown = trendsAccess !== null;
  const trendOwner = user?.id && trendsAccess === true
    ? user.id
    : null;

  const [trendState, setTrendState] = useState<{
    owner: string | null;
    points: TrendPoint[];
    loaded: boolean;
    loading: boolean;
    error: boolean;
  }>({
    owner: null,
    points: [],
    loaded: false,
    loading: false,
    error: false,
  });

  const trendRequest = useRef(0);
  const activeOwner = useRef<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const refreshLock = useRef(false);

  useLayoutEffect(() => {
    activeOwner.current = trendOwner;
    return () => {
      activeOwner.current = null;
      trendRequest.current += 1;
    };
  }, [trendOwner]);

  const loadTrends = useCallback(async () => {
    if (!trendOwner || activeOwner.current !== trendOwner) return;

    const request = ++trendRequest.current;

    setTrendState(previous => ({
      owner: trendOwner,
      points: previous.owner === trendOwner ? previous.points : [],
      loaded: previous.owner === trendOwner && previous.loaded,
      loading: true,
      error: false,
    }));

    try {
      const response = await fetchProInsight<{ points: TrendPoint[] }>('manual-activity-trends');

      if (request !== trendRequest.current || activeOwner.current !== trendOwner) return;

      if (!Array.isArray(response.points) || response.points.some((point) => !point || typeof point.week_start !== 'string')) {
        throw new Error('Invalid weekly trend');
      }

      setTrendState({
        owner: trendOwner,
        points: response.points,
        loaded: true,
        loading: false,
        error: false,
      });
    } catch {
      if (request !== trendRequest.current || activeOwner.current !== trendOwner) return;

      setTrendState(previous => ({
        ...previous,
        loading: false,
        error: !previous.loaded,
      }));
    }
  }, [trendOwner]);

  useEffect(() => {
    if (!trendOwner) {
      setTrendState({
        owner: null,
        points: [],
        loaded: false,
        loading: false,
        error: false,
      });
      return;
    }

    void loadTrends();
  }, [trendOwner, loadTrends]);

  useEffect(
    () => subscribeManualActivityChanges(() => { void loadTrends(); }),
    [loadTrends]
  );

  const currentTrend = trendOwner && trendState.owner === trendOwner
    ? trendState
    : null;

  const points = currentTrend?.points ?? [];
  const trendLoaded = currentTrend?.loaded ?? false;
  const trendLoading = currentTrend?.loading ?? Boolean(trendOwner);
  const trendError = currentTrend?.error ?? false;

  const handleRefresh = useCallback(async () => {
    if (refreshLock.current) return;

    refreshLock.current = true;
    setRefreshing(true);

    try {
      await Promise.allSettled([refresh(), loadTrends()]);
    } finally {
      refreshLock.current = false;
      setRefreshing(false);
    }
  }, [refresh, loadTrends]);

  const trendKey = `${pillar}_manual_points` as const;
  const values = points.map((point) => Number(point[trendKey] ?? 0));
  const labels = points.map((point) => point.week_start.slice(5));

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-dark">
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerClassName="px-[20px] pt-md pb-xl gap-[20px]"
        refreshControl={user ? (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void handleRefresh()}
            tintColor={colors.lime}
          />
        ) : undefined}
      >
        <AppTopBar actionVariant="rings" leftAccessory={<Pressable onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Go back" hitSlop={8} className="h-[44px] w-[44px] rounded-full border border-track bg-surface-raised items-center justify-center active:opacity-70"><Feather name="chevron-left" size={20} color={colors.text} /></Pressable>} />
        <View className="gap-xs">
          <Text className="font-heading text-white text-[34px] uppercase">{pillar} activity</Text>
          <Text className="font-body text-muted-text text-[14px]">Your manual logs are available on Free and Pro.</Text>
        </View>

        {trendsAccess === true ? (
          <View style={{ padding: 20, rowGap: 16 }} className="rounded-[24px] bg-surface">
            <Text className="font-heading-bold text-lime text-[11px] tracking-label uppercase">Manual activity trend · Pro</Text>
            {trendLoading && !trendLoaded ? (
              <View className="gap-md">
                {[0, 1, 2, 3].map(index => (
                  <SkeletonBlock key={index} height={18} />
                ))}
              </View>
            ) : points.length ? (
              <ActivityTrendChart values={values} labels={labels} />
            ) : trendLoaded ? (
              <Text className="font-body text-muted-text text-[14px]">Your weekly trend will appear as you log activities.</Text>
            ) : trendError ? (
              <Text className="font-body text-muted-text text-[14px]">Weekly trends are currently unavailable.</Text>
            ) : null}
          </View>
        ) : user && entitlementKnown ? (
          <ProLockedPreview
            lock={PRO_MOMENTS.progressTrends}
            source="progressTrends"
            feature="trends"
            userId={user?.id}
            onPress={() => navigateToProSubscription(navigation, 'progressTrends', 'Manual activity trends', user?.id, 'lock', 'trends')}
          >
            <ActivityTrendChart values={[]} labels={['W1', 'W2', 'W3', 'W4']} locked />
          </ProLockedPreview>
        ) : user ? (
          <View className="gap-sm rounded-[24px] bg-surface p-[20px]">
            <SkeletonBlock width="55%" height={14} />
            <SkeletonBlock height={90} />
          </View>
        ) : (
          <View className="gap-sm rounded-[24px] bg-surface p-[20px]">
            <Text className="font-body text-muted-text text-[14px]">Sign in to see your saved activity history and Pro trend preview.</Text>
            <PillButton label="Log in" onPress={() => navigation.navigate('Login')} />
          </View>
        )}

        <View className="gap-md">
          <View className="flex-row items-center justify-between">
            <Text className="font-heading-bold text-white text-[16px] uppercase">Logged activities</Text>
            <Pressable onPress={() => navigation.navigate('ManualActivityLog', { pillar })} accessibilityRole="button" className="min-h-[44px] flex-row items-center gap-xs rounded-full bg-surface-raised px-md active:opacity-70"><Feather name="plus" size={15} color={colors.lime} /><Text className="font-heading-bold text-lime text-[13px] uppercase">Log activity</Text></Pressable>
          </View>
          {loading && !loaded ? (
            <View className="gap-md">
              {[0, 1, 2].map(index => (
                <View key={index} style={{ padding: 16, rowGap: 8 }} className="rounded-[24px] bg-surface">
                  <SkeletonBlock width="65%" height={16} />
                  <SkeletonBlock width="40%" height={14} />
                </View>
              ))}
            </View>
          ) : null}
          {!loaded && !loading && error ? (
            <Text className="font-body text-muted-text text-[14px]">{error}</Text>
          ) : null}
          {loaded && !activities.length ? (
            <View style={{ padding: 20 }} className="rounded-[24px] bg-surface"><Text className="font-body text-subtle text-[14px] text-center">No manual activities logged yet.</Text></View>
          ) : null}
          {activities.map((activity) => {
            const minimum = pillar === 'mind' ? 5 : 15;
            const underMinimum = activity.duration_minutes != null && activity.duration_minutes < minimum;
            return (
              <View key={activity.id} style={{ padding: 16, rowGap: 8 }} className="rounded-[24px] bg-surface">
                <View className="flex-row items-start justify-between gap-sm">
                  <Text className="flex-1 font-heading-bold text-white text-[14px] leading-[20px] uppercase">{manualActivityLabel(activity)}</Text>
                  <Text className="font-body text-muted-text text-[12px]">{activity.activity_date}</Text>
                </View>
                <Text className="font-body text-muted-text text-[14px]">
                  {[activity.duration_minutes != null ? `${activity.duration_minutes} min` : null, activity.intensity, activity.pillar === 'bond' ? activity.contact_day ? 'Contact day' : 'Non-contact' : null].filter(Boolean).join(' · ')}
                </Text>
                {underMinimum ? <Text className="font-body text-muted-text text-[14px] leading-[20px]">Saved to history · below score minimum</Text> : null}
                {activity.notes ? <Text className="font-body text-subtle text-[14px] leading-[21px]">{activity.notes}</Text> : null}
              </View>
            );
          })}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
