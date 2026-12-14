import { confirmNotificationPresentation } from '../lib/pushNotifications';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useNavigation, useRoute, useIsFocused, type NavigationProp, type RouteProp } from '@react-navigation/native';
import type { BottomTabsParamList } from '../navigation/BottomTabNavigator';

import BodyActionCard from '../components/body/BodyActionCard';
import DashboardSectionHeading from '../components/dashboard/DashboardSectionHeading';
import ManualActivitySection from '../components/manualActivities/ManualActivitySection';
import PresentDadMode from '../components/bond/PresentDadMode';
import type { DashboardSection } from '../components/AccountSheet';
import FadeInView from '../components/FadeInView';
import GlobalErrorToastReporter from '../components/GlobalErrorToastReporter';
import PillarScreen from '../components/PillarScreen';
import PillarSkeleton from '../components/skeleton/PillarSkeleton';
import { useAuth } from '../contexts/AuthContext';
import { useDashboard } from '../hooks/useDashboard';
import { colors } from '../theme';
import type { AppStackParamList } from '../navigation/AppNavigator';

export default function BondScreen({
  dashboardSection,
  onSelectDashboardSection,
}: {
  dashboardSection?: DashboardSection;
  onSelectDashboardSection?: (section: DashboardSection) => void;
} = {}) {
  const { user } = useAuth();
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  const route = useRoute<RouteProp<BottomTabsParamList, 'Bond'>>();
  const focused = useIsFocused();
  const suggestion = useRef<React.ElementRef<typeof View>>(null);
  const scrollRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  const revealTarget = useRef<{y:number;token:string|undefined;owner:string}|null>(null);
  const [suggestionLaidOut, setSuggestionLaidOut] = useState(false);
  const reveal = route.name === 'Bond' && route.params?.revealPresentDad === true;
  const bondNavigation = useNavigation<NavigationProp<BottomTabsParamList, 'Bond'>>();
  useEffect(() => {
    if (!focused || !reveal || !user?.id || !suggestionLaidOut) return;
    // Reveal the existing control only. Never call PresentDadMode.open/start.
    const content = scrollRef.current?.getInnerViewRef();
    if (!content) return;
    let active = true;
    suggestion.current?.measureLayout(content, (_x, y) => {
      if (!active) return;
      const targetY = Math.max(0, y - 16);
      revealTarget.current={y:targetY,token:route.params?.notificationOperation,owner:user.id};
      scrollRef.current?.scrollTo({ y: targetY, animated: true });
      if(targetY===0) void confirmNotificationPresentation(route.params?.notificationOperation,user.id);
      bondNavigation.setParams({ revealPresentDad: undefined });
    });
    return () => { active = false; };
  }, [focused, reveal, user?.id, bondNavigation, suggestionLaidOut, route.params?.notificationOperation]);
  const { data, loading, error, refresh } = useDashboard(user?.id);
  const refreshInFlight = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const bondScore = useMemo(
    () => (typeof data?.bondScore === 'number' ? Math.round(data.bondScore) : null),
    [data?.bondScore],
  );

  const onRefresh = useCallback(async () => {
    if (refreshInFlight.current) return;
    refreshInFlight.current = true;
    setRefreshing(true);
    try { await refresh(); } finally { refreshInFlight.current = false; setRefreshing(false); }
  }, [refresh]);

  const onViewBondScore = useCallback(() => {
    navigation.navigate('Tabs', {
      screen: 'Home',
      params: { openScoreDetail: true },
    });
  }, [navigation]);

  const clearOpenPresentDad = useCallback(
    () => bondNavigation.setParams({ openPresentDad: undefined }),
    [bondNavigation],
  );

  return (
    <PillarScreen
      ringsActions
      preserveContentOnRefresh
      scrollRef={scrollRef}
      onScroll={({nativeEvent})=>{
        const target=revealTarget.current;
        const maximum = Math.max(0, nativeEvent.contentSize.height-nativeEvent.layoutMeasurement.height);
        if(target && Math.abs(nativeEvent.contentOffset.y-Math.min(target.y,maximum))<2){
          revealTarget.current=null;
          void confirmNotificationPresentation(target.token,target.owner);
        }
      }}
      loading={loading && !data}
      skeleton={<PillarSkeleton score cards={3} />}
      refreshing={refreshing}
      onRefresh={user?.id ? onRefresh : undefined}
      error={data ? null : error}
      errorMessage="We couldn't load your Bond tools. Please try again."
      dashboardSection={dashboardSection}
      onSelectDashboardSection={onSelectDashboardSection}
    >
      <GlobalErrorToastReporter message={!data ? error : null} />
      <FadeInView>
        <DashboardSectionHeading title="Bond" subtitle="Built for dads, by dads. Kill the old version of you." data={data} highlight="bond" />
      </FadeInView>

      <FadeInView delay={90}>
        <Pressable
          onPress={onViewBondScore}
          accessibilityRole="button"
          accessibilityLabel="View your report"
          className="self-center flex-row items-center gap-xs min-h-[44px] justify-center active:opacity-70"
        >
          <Text className="font-heading-bold text-subtle text-[13px] tracking-[1.5px] uppercase">View your report</Text>
          <Feather name="chevron-right" size={15} color={colors.textSecondary} />
        </Pressable>
        {data && !data.scoreError && (bondScore == null || bondScore === 0) ? (
          <Text className="font-body text-muted-text text-[14px] leading-[18px] mt-sm">
            Log a Bond activity below to start contributing to your score.
          </Text>
        ) : null}
      </FadeInView>

      <FadeInView delay={130}>
        <View ref={suggestion} collapsable={false} onLayout={() => setSuggestionLaidOut(true)}>
          <PresentDadMode
            rings
            key={user?.id}
            userId={user?.id}
            onScoreRefresh={() => void refresh()}
            onViewBondScore={onViewBondScore}
            completionSessionId={route.name === 'Bond' ? route.params?.completedPresentDadSessionId : undefined}
            notificationOperation={route.name === 'Bond' ? route.params?.notificationOperation : undefined}
            openRequest={route.name === 'Bond' ? route.params?.openPresentDad : undefined}
            onOpenRequestHandled={clearOpenPresentDad}
          />
        </View>
      </FadeInView>

      <FadeInView delay={180}>
        <BodyActionCard
          eyebrow="Dad Days"
          title="Make memories"
          description="Search by age, budget and distance."
          icon="sun"
          actionLabel="Find Dad Days near you"
          onPress={() => navigation.navigate('DadDaysSearch')}
        />
      </FadeInView>

      <FadeInView delay={230}>
        <BodyActionCard
          eyebrow="Cook Together"
          title="Meals that matter"
          description="Cook with your kids and build connection."
          icon="coffee"
          actionLabel="Open Cook Together recipes"
          onPress={() => navigation.navigate('CookTogether')}
        />
      </FadeInView>

      <FadeInView delay={270}>
        <BodyActionCard
          eyebrow="Co-parenting"
          title="Shared calendar"
          description="Manage custody dates and shared events."
          icon="calendar"
          actionLabel="Open co-parenting calendar"
          onPress={() => navigation.navigate('SharedCalendar')}
        />
      </FadeInView>

      <FadeInView delay={310}>
        <BodyActionCard
          eyebrow="Milestone tracker"
          title="Moments that matter"
          description="Log the moments that matter."
          icon="heart"
          actionLabel="Open milestone tracker"
          onPress={() => navigation.navigate('MilestoneTracker')}
        />
      </FadeInView>

      <ManualActivitySection pillar="bond" rings userId={user?.id} />
    </PillarScreen>
  );
}
