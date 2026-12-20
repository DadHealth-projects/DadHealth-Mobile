import DashboardSectionHeading from '../components/dashboard/DashboardSectionHeading';
import Surface from '../components/ui/Surface';
import ListRow from '../components/ui/ListRow';
import PillButton from '../components/ui/PillButton';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import * as Navigation from '@react-navigation/native';
import { useNavigation } from '@react-navigation/native';
import type { NavigationProp } from '@react-navigation/native';
import type { BottomTabsParamList } from '../navigation/BottomTabNavigator';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';

import type { DashboardSection } from '../components/AccountSheet';
import FadeInView from '../components/FadeInView';
import InlineFormError from '../components/InlineFormError';
import LimeButton from '../components/LimeButton';
import MoodWeekCard from '../components/dashboard/MoodWeekCard';
import ManualActivitySection from '../components/manualActivities/ManualActivitySection';
import SectionHeader from '../components/dashboard/SectionHeader';
import MindQuickFixes from '../components/mind/MindQuickFixes';
import PersonalisedMindPlanSheet from '../components/mind/PersonalisedMindPlanSheet';
import MindPlanLockedCard from '../components/mind/MindPlanLockedCard';
import StatTile from '../components/mockup/StatTile';
import PillarScreen from '../components/PillarScreen';
import PillarSkeleton from '../components/skeleton/PillarSkeleton';
import { useAuth } from '../contexts/AuthContext';
import { useNetworkStatus } from '../contexts/NetworkContext';
import { useDashboard } from '../hooks/useDashboard';
import { checkInDate } from '../lib/checkInCalendar';
import { MOOD_OPTIONS } from '../components/mockup/MoodCheckInRow';
import { useMindPlan } from '../hooks/useMindPlan';
import { planDestination, validPlanDestination, type PlanDestination } from '../lib/mindPlan';
import { useEntitlement } from '../hooks/useEntitlement';
import { navigateToProSubscription } from '../lib/proNavigation';
import { trackEvent } from '../lib/analytics';
import { useProgressSleep } from '../hooks/useProgressSleep';
import type { AppStackParamList } from '../navigation/AppNavigator';
import { colors } from '../theme';
import { STATS_EXTENDED } from '../lib/homeContent';
import CrisisSupportSheet from '../components/CrisisSupportSheet';
import {
  MOOD_WEEK_LABELS,
  getCurrentWeekDayKeys,
  getMoodSummary,
  getMoodWeek,
} from '../lib/dashboard.utils';

/**
 * Mind tab — the web dashboard MIND screen's features
 * (`dashboardPreview/MindScreen.tsx`: 4-4-4 breathing, evening journal,
 * mood this week) in Mockup 2's layout, with the mockup's copy and
 * stat tiles.
 */
export default function MindScreen({
  dashboardSection,
  onSelectDashboardSection,
}: {
  dashboardSection?: DashboardSection;
  onSelectDashboardSection?: (section: DashboardSection) => void;
} = {}) {
  const [crisisOpen, setCrisisOpen] = useState(false);
  const showCrisisSupportDetails = () => setCrisisOpen(true);
  const { user } = useAuth();
  const { isOffline } = useNetworkStatus();
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  const route = Navigation.useRoute<Navigation.RouteProp<BottomTabsParamList, 'Mind'>>();
  const { data, loading, error, refresh } = useDashboard(user?.id);

  const todayCheckInDate = checkInDate(data?.checkInCalendar);
  const todayMood = todayCheckInDate
    ? data?.moodLogs.find(log => log.date === todayCheckInDate)?.mood_value
    : undefined;
  const todayMoodKnown = MOOD_OPTIONS.some(
    option => option.value === todayMood
  );
  const entitlement = useEntitlement({
    isPro: data?.isPro ?? null,
    trialActive: data?.trialActive ?? null,
    loading,
  });
  const mindPlanAccess = entitlement.can('mind_plan');
  const focused = Navigation.useIsFocused();
  const mindPlan = useMindPlan(user?.id, mindPlanAccess, focused);
  const pendingPlanDestination = useRef<PlanDestination | null>(null);
  const closingPlan = useRef(false);
  const pendingPlanUpgrade = useRef<string | null>(null);
  const [planNativePresented, setPlanNativePresented] = useState(false);
  const planResult = mindPlan.view?.result ?? null;
  const planAccess = planResult?.state === 'locked' ? false : mindPlan.view?.verified ? true : null;
  const trendsAccess = entitlement.can('trends');
  const sleepInsights = useProgressSleep(user?.id, trendsAccess === true);
  const refreshInFlight = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const [mindPlanOpen, setMindPlanOpen] = useState(false);
  useEffect(() => {
    pendingPlanDestination.current = null;
    pendingPlanUpgrade.current = null;
    closingPlan.current = false;
    setMindPlanOpen(false);
    setPlanNativePresented(false);
  }, [user?.id]);
  useEffect(() => {
    if (!route.params?.openPersonalisedPlan || !user || closingPlan.current) {
      return;
    }

    setMindPlanOpen(true);

    navigation.setParams({
      openPersonalisedPlan: false,
    } as never);
  }, [route.params?.openPersonalisedPlan, user?.id, navigation]);

  useEffect(() => {
    if (!mindPlan.view?.verified || mindPlan.isOffline) pendingPlanDestination.current = null;
  }, [mindPlan.view?.verified, mindPlan.isOffline]);
  const closeMindPlan = () => { closingPlan.current = true; setMindPlanOpen(false); };
  const openPlanActivity = (actionNumber: number) => {
    if (!user || !mindPlanOpen || closingPlan.current || mindPlan.view?.busy || !mindPlan.view?.verified) return;
    const target = planDestination(user.id, planResult, actionNumber);
    if (!target) return;
    pendingPlanDestination.current = target;
    closeMindPlan();
  };
  const finishPlanDismissal = () => {
    if (mindPlanOpen) return;
    closingPlan.current = false;
    setPlanNativePresented(false);
    const upgradeOwner = pendingPlanUpgrade.current; pendingPlanUpgrade.current = null;
    if (upgradeOwner && upgradeOwner === user?.id && planResult?.state === 'locked' && focused) {
      navigateToProSubscription(navigation, 'mind_plan', 'Personalised Mind Plan', user.id, 'lock');
    }
    const target = pendingPlanDestination.current; pendingPlanDestination.current = null;
    if (!target || !focused || !mindPlan.view?.verified || !validPlanDestination(target, user?.id, planResult)) return;
    if (target.action.route === 'BreathingSession') navigation.navigate('BreathingSession');
    else navigation.navigate('Journal', { planPrompt: {
      owner: target.owner, planId: target.planId, actionId: target.action.id, prompt: target.action.instruction,
    } });
  };

  const trendLockViewed = useRef(false);
  useEffect(() => {
    if (trendsAccess !== false || trendLockViewed.current) return;
    trendLockViewed.current = true;
    trackEvent('lock_viewed', { feature: 'trends', source: 'trends' }, user?.id);
  }, [trendsAccess, user?.id]);

  const hasUser = Boolean(user?.id);
  const onRefresh = useCallback(async () => {
    if (!hasUser || refreshInFlight.current) return;
    refreshInFlight.current = true;
    setRefreshing(true);
    try {
      await Promise.all([refresh(), sleepInsights.refresh()]);
    } finally {
      refreshInFlight.current = false;
      setRefreshing(false);
    }
  }, [hasUser, refresh, sleepInsights.refresh]);

  const moodWeek = useMemo(
    () => getMoodWeek(data?.moodLogs ?? [], getCurrentWeekDayKeys()),
    [data?.moodLogs],
  );
  const moodSummary = useMemo(() => getMoodSummary(moodWeek, Boolean(data)), [moodWeek, data]);

  return (
    <PillarScreen ringsActions
      loading={loading && !data}
      skeleton={<PillarSkeleton cards={3} />}
      refreshing={refreshing}
      onRefresh={hasUser ? onRefresh : undefined}
      errorMessage="We couldn't load Mind. Please try again."
      dashboardSection={dashboardSection}
      onSelectDashboardSection={onSelectDashboardSection}
    >
      {crisisOpen ? <CrisisSupportSheet onClose={() => setCrisisOpen(false)} /> : null}

      <FadeInView>
        <DashboardSectionHeading title="Mind" subtitle="Opening up about feelings and seeking help is not a sign of weakness, but of strength." data={data} highlight="mind" signedIn={Boolean(user?.id)} />
      </FadeInView>

      <FadeInView delay={80}>
        <View
          style={{ borderCurve: 'continuous' }}
          className="rounded-[24px] bg-surface p-[20px] gap-[10px]"
        >
          <Text className="font-heading-bold text-lime text-[13px] tracking-[2px] uppercase">
            Today's check-in
          </Text>

          <Text
            accessibilityRole="header"
            className="font-heading-bold text-white text-[22px] leading-[26px] uppercase"
          >
            How’s your head today?
          </Text>

          <View className="flex-row flex-wrap gap-[6px]">
            {MOOD_OPTIONS.map(option => {
              const selected = option.value === todayMood;

              return (
                <View
                  key={option.key}
                  accessible
                  accessibilityLabel={option.label + (selected ? ', recorded mood today' : '')}
                  className={`min-h-[40px] grow shrink-0 items-center justify-center rounded-full px-[8px] py-[8px] ${
                    selected ? 'bg-lime' : 'bg-surface-raised'
                  }`}
                >
                  <Text
                    className={`font-body-semibold text-[12px] text-center ${
                      selected ? 'text-dark' : 'text-subtle'
                    }`}
                  >
                    {option.label}
                  </Text>
                </View>
              );
            })}
          </View>

          {!todayMoodKnown ? (
            <Text className="font-body text-subtle text-[13px]">
              {!data || !todayCheckInDate || data.checkedInToday == null
                ? 'Check-in result unavailable.'
                : data.checkedInToday
                  ? 'Today’s mood result unavailable.'
                  : 'Not checked in today yet.'}
            </Text>
          ) : null}
        </View>
      </FadeInView>

      <FadeInView delay={100}>
        <View
          style={{ borderCurve: 'continuous' }}
          className="rounded-[24px] bg-lime p-[20px] gap-[6px]"
        >
          <Text className="font-heading-bold text-dark text-[13px] tracking-[2px] uppercase">
            Weakest pillar? Start here
          </Text>
          <Text
            accessibilityRole="header"
            className="font-heading-bold text-dark text-[28px] leading-[32px] uppercase"
          >
            5-minute Mind Reset
          </Text>
          <Text className="font-body text-dark text-[14px] leading-[20px]">
            1 minute of 4-4-4 breathing, then a guided reset.
          </Text>
          <Pressable
            onPress={() => navigation.navigate('BreathingSession')}
            accessibilityRole="button"
            accessibilityLabel="Start the five-minute Mind Reset"
            className="mt-[6px] min-h-[48px] rounded-full bg-dark items-center justify-center px-md active:opacity-80"
          >
            <Text className="font-heading-bold text-lime text-[15px] tracking-[2px] uppercase">
              Start Reset
            </Text>
          </Pressable>
        </View>
      </FadeInView>

      <Pressable
        onPress={showCrisisSupportDetails}
        accessibilityRole="button"
        accessibilityLabel="Need urgent help?"
        accessibilityHint="Opens UK support details and local support options. Choose a separate Call or Text action."
        className="min-h-[48px] self-start justify-center px-xs active:opacity-70"
      >
        <Text className="font-body-semibold text-lime text-[14px] underline">Need urgent help?</Text>
      </Pressable>

      <FadeInView delay={130}>
          <MindFeatureRow rings
            icon="edit-3"
            eyebrow="Private journal"
            title="Journal"
            description="Write freely or use three prompts. Private entries. Just for you."
            onPress={() => navigation.navigate('Journal')}
            accessibilityLabel="Open private Journal"
          />
      </FadeInView>



      {user ? (
        <FadeInView delay={170}>
          {planAccess === true ? (
            <Pressable
              onPress={() => { if (!closingPlan.current && !planNativePresented) { setMindPlanOpen(true); void mindPlan.refresh(); } }}
              accessibilityRole="button"
              accessibilityLabel="Open your personalised Mind plan"
              className="gap-sm rounded-[24px] bg-surface p-[20px] active:opacity-75"
            >
              <Text className="font-heading-bold text-lime text-[11px] tracking-label uppercase">Pro</Text>
              <Text className="font-heading-bold text-white text-[22px] leading-[26px] uppercase">Personalised Mind Plan</Text>
              <Text className="font-body text-[16px] leading-[22px] text-muted-text">
                A seven-day plan shaped around your goals.
              </Text>
              <Text className="font-heading-bold text-lime text-[14px] uppercase">Open plan</Text>
            </Pressable>
          ) : planAccess === false ? (
            <MindPlanLockedCard rings
              userId={user.id}
              onUnlock={() => navigateToProSubscription(navigation, 'mind_plan', 'Personalised Mind Plan', user.id, 'lock')}
            />
          ) : (
            <Pressable onPress={() => { if (!closingPlan.current && !planNativePresented) { setMindPlanOpen(true); void mindPlan.refresh(); } }} accessibilityRole="button" accessibilityLabel="View your personalised Mind plan" className="gap-sm rounded-[24px] bg-surface p-[20px]">
              <Text className="font-heading-bold text-white text-[22px] leading-[26px] uppercase">Personalised Mind Plan</Text>
              <Text className="font-body text-[16px] leading-[22px] text-white">A seven-day plan shaped around your goals.</Text>
              <Text className="font-heading-bold text-lime text-[14px] uppercase">View plan</Text>
            </Pressable>
          )}
        </FadeInView>
      ) : null}

      <FadeInView delay={180}><MindQuickFixes rings /></FadeInView>

      {user ? <PersonalisedMindPlanSheet rings key={user.id} visible={mindPlanOpen} view={mindPlan.view}
        offline={mindPlan.isOffline} userId={user.id} onClose={closeMindPlan} onDismiss={finishPlanDismissal}
        onShow={() => setPlanNativePresented(true)} onStart={mindPlan.start} onComplete={mindPlan.complete}
        onActivity={openPlanActivity} onUnlock={() => { if (!closingPlan.current) { pendingPlanUpgrade.current = user.id; closeMindPlan(); } }} /> : null}

      <FadeInView delay={190}>
        <View className="gap-sm">
          <MindFeatureRow rings
            icon="heart"
            eyebrow="Talk to someone"
            title="Find a therapist"
            description="Filtered for dads. Evening and weekend slots. People who get it."
            onPress={() => navigation.navigate('TherapistDirectory')}
            accessibilityLabel="Open therapist directory"
          />
          <MindFeatureRow rings
            icon="users"
            eyebrow="I just need to talk"
            title="Community"
            description="Connect with dads going through the same chapter as you."
            onPress={() => navigation.navigate('Tabs', { screen: 'Squad' })}
            accessibilityLabel="Open Dad Health Community"
          />
        </View>
      </FadeInView>

      {!isOffline && error && !data ? <InlineFormError message={error} /> : null}

      <FadeInView delay={210}>
        {!user ? (
          <MoodAccessPanel rings
            title="Login required"
            description="Log in to view your mood and sleep this week."
            actionLabel="Log in"
            onPress={() => navigation.navigate('Login')}
          />
        ) : (
          <MoodWeekCard
            values={moodWeek}
            labels={MOOD_WEEK_LABELS}
            summary={moodSummary}
            flat
            rings
            actionLabel={trendsAccess === false ? 'View mood trends' : undefined}
            onAction={trendsAccess === false ? () => navigateToProSubscription(navigation, 'trends', 'Mood trends', user?.id, 'lock') : undefined}
          />
        )}
      </FadeInView>

      {user ? (
        <FadeInView delay={270}>
          {trendsAccess === true ? (
            <View className="gap-md rounded-[24px] bg-surface p-[20px]">
              <SectionHeader title="Mood correlation" caption="Pattern spotted" />
              <Text className="font-body text-muted-text text-[14px] leading-[21px]">{sleepInsights.pattern}</Text>
            </View>
          ) : trendsAccess === false ? (
            <View className="">
              <Pressable
                onPress={() => navigateToProSubscription(navigation, 'trends', 'Mood trends', user.id, 'lock')}
                accessibilityRole="button"
                accessibilityLabel="View mood trends with Pro"
                className="gap-md rounded-[24px] bg-surface p-[20px] active:opacity-75"
              >
                <View className="flex-row items-start justify-between gap-sm">
                  <View className="flex-1 gap-xs">
                    <Text className="font-heading-bold text-lime text-[10px] tracking-label uppercase">Mood trend</Text>
                    <Text className="font-heading text-white text-[20px] leading-[23px] uppercase">See your patterns</Text>
                  </View>
                  <View
                    accessible
                    accessibilityLabel="Pro feature"
                    className="min-h-[22px] flex-row items-center gap-[4px] rounded-full bg-lime px-sm"
                  >
                    <MaterialCommunityIcons name="crown" size={12} color={colors.dark} />
                    <Text className="font-heading-bold text-dark text-[9px] tracking-[0.5px] uppercase">Pro</Text>
                  </View>
                </View>
                <Text className="font-body text-muted-text text-[14px] leading-[18px]">
                  Your mood over 4 weeks, and what moves it.
                </Text>
                <View className="min-h-[38px] items-center justify-center rounded-button border border-lime px-md">
                  <Text className="font-heading-bold text-lime text-[11px] tracking-label uppercase">View my trends →</Text>
                </View>
              </Pressable>
            </View>
          ) : null}
        </FadeInView>
      ) : null}


      <ManualActivitySection pillar="mind" rings userId={user?.id} />

      <FadeInView delay={300}>
        <View className="gap-md rounded-[24px] bg-surface p-[20px]">
          <SectionHeader title="Mind facts" />
          <View className="flex-row gap-md">
            <StatTile value="1 in 8" label="UK men have experienced mental health symptoms" />
            <StatTile value={STATS_EXTENDED[2].value} label={STATS_EXTENDED[2].label} />
          </View>
        </View>
      </FadeInView>

    </PillarScreen>
  );
}

function MoodAccessPanel({
  rings = false,
  title,
  description,
  actionLabel,
  onPress,
}: {
  rings?: boolean;
  title: string;
  description: string;
  actionLabel: string;
  onPress: () => void;
}) {
  return (
    <View className={rings ? 'gap-md rounded-[24px] bg-surface p-[20px]' : 'gap-md border-b border-border pb-md'}>
      <View className="flex-row items-start gap-md">
        <View className="h-[40px] w-[40px] rounded-full bg-lime items-center justify-center">
          <Feather name="bar-chart-2" size={18} color={colors.dark} />
        </View>
        <View className="flex-1 min-w-0">
          <Text className="font-heading-bold text-white text-[17px] uppercase">{title}</Text>
          <Text className="font-body text-muted-text text-[14px] leading-[18px] mt-xs">{description}</Text>
        </View>
        <Feather name="lock" size={17} color={colors.lime} />
      </View>
      <LimeButton label={actionLabel} onPress={onPress} />
    </View>
  );
}

function MindFeatureRow({
  icon,
  eyebrow,
  title,
  description,
  featured = false,
  embedded = false,
  rings = false,
  onPress,
  accessibilityLabel,
}: {
  icon: keyof typeof Feather.glyphMap;
  eyebrow?: string;
  title: string;
  description: string;
  featured?: boolean;
  embedded?: boolean;
  rings?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  if (rings) return featured ? (
    <Surface variant="focus" className="gap-md">
      <Text className="font-heading-bold text-lime text-[13px] tracking-[2px] uppercase">{eyebrow}</Text>
      <Text className="font-heading text-white text-[28px] uppercase">{title}</Text>
      <Text className="font-body text-subtle text-[14px] leading-[20px]">{description}</Text>
      {onPress ? <PillButton label={title} accessibilityLabel={accessibilityLabel} onPress={onPress} /> : null}
    </Surface>
  ) : <Surface className="py-xs"><ListRow icon={icon} title={title} detail={[eyebrow, description].filter(Boolean).join(' \u00b7 ')} onPress={onPress} accessibilityLabel={accessibilityLabel} /></Surface>;
  const content = (
    <View className={`min-h-[86px] flex-row items-center gap-md rounded-button px-md py-md ${embedded ? '' : featured ? 'border border-lime/25 bg-lime/5' : 'border border-border bg-card'}`}>
      <View className="h-[42px] w-[42px] rounded-full bg-lime items-center justify-center">
        <Feather name={icon} size={19} color={colors.dark} />
      </View>
      <View className="flex-1 min-w-0">
        {eyebrow ? (
          <Text className="font-body-semibold text-lime text-[10px] tracking-[1.4px] uppercase mb-xs">
            {eyebrow}
          </Text>
        ) : null}
        <Text className="font-heading-bold text-white text-[17px] uppercase">{title}</Text>
        <Text className="font-body text-muted-text text-[14px] leading-[18px] mt-xs">{description}</Text>
      </View>
      {onPress ? <Feather name="chevron-right" size={20} color={colors.lime} /> : null}
    </View>
  );

  if (!onPress) return content;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? title} className="active:opacity-75">
      {content}
    </Pressable>
  );
}
