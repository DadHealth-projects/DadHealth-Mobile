import DashboardSectionHeading from '../components/dashboard/DashboardSectionHeading';
import Surface from '../components/ui/Surface';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useNavigation, useRoute, type NavigationProp, type RouteProp } from '@react-navigation/native';

import type { DashboardSection } from '../components/AccountSheet';
import FadeInView from '../components/FadeInView';
import GlobalErrorToastReporter from '../components/GlobalErrorToastReporter';
import InlineFormError from '../components/InlineFormError';
import LimeButton from '../components/LimeButton';
import MiniBarChart from '../components/dashboard/MiniBarChart';
import PillarScreen from '../components/PillarScreen';
import PillarSkeleton from '../components/skeleton/PillarSkeleton';
import ProUpgradeSection from '../components/ProUpgradeSection';
import BodyProLockedCard from '../components/body/BodyProLockedCard';
import BodyActionCard from '../components/body/BodyActionCard';
import ProBadge from '../components/dashboard/ProBadge';
import SectionHeader from '../components/dashboard/SectionHeader';
import ManualActivitySection from '../components/manualActivities/ManualActivitySection';
import TagPill from '../components/dashboard/TagPill';
import { useAuth } from '../contexts/AuthContext';
import { useDashboard } from '../hooks/useDashboard';
import { useEntitlement } from '../hooks/useEntitlement';
import { useFitnessLibrary } from '../hooks/useFitnessLibrary';
import { useFitnessSummary } from '../hooks/useFitnessSummary';
import { checkInDate } from '../lib/checkInCalendar';
import { MOOD_WEEK_LABELS } from '../lib/dashboard.utils';
import { PRO_LOCKS, PRO_MOMENTS } from '../lib/proMoments';
import type { AppStackParamList } from '../navigation/AppNavigator';
import type { BottomTabsParamList } from '../navigation/BottomTabNavigator';
import { syncAppleHealthIfConnected } from '../lib/appleHealth';
import { syncHealthConnectIfConnected } from '../lib/healthConnect';
import { navigateToProSubscription } from '../lib/proNavigation';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '../theme';

const EMPTY_BODY_WEEK = [0, 0, 0, 0, 0, 0, 0];

const EQUIPMENT_LABEL = {
  none: 'No equipment',
  dumbbells: 'Dumbbells',
  full_gym: 'Full gym',
} as const;

const FOCUS_LABEL = {
  full_body: 'Full body',
  upper: 'Upper body',
  lower: 'Lower body',
  core: 'Core',
} as const;

function formatMoveCount(count: number): string {
  return `${count} ${count === 1 ? 'move' : 'moves'}`;
}

function FlatSection({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <View className={`border-b border-border pb-lg ${className}`}>{children}</View>;
}

/**
 * Fit tab — every feature of the web dashboard FITNESS screen
 * (`dashboardPreview/FitnessScreen.tsx`): the four stat cards, the featured
 * workout card, the TDEE teaser and the body-this-week chart. Copy verbatim,
 * laid out in the mockups' native card language.
 */
export default function FitnessScreen({
  dashboardSection,
  onSelectDashboardSection,
}: {
  dashboardSection?: DashboardSection;
  onSelectDashboardSection?: (section: DashboardSection) => void;
} = {}) {
  const { user } = useAuth();
  const hasUser = Boolean(user?.id);
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  const tabNavigation = useNavigation<NavigationProp<BottomTabsParamList, 'Fit'>>();
  const route = useRoute<RouteProp<BottomTabsParamList, 'Fit'>>();
  const openWorkoutLibrary = route.name === 'Fit' && route.params?.openWorkoutLibrary === true;
  const standalone = !dashboardSection;
  const Section = standalone ? FlatSection : Surface;
  const { data, loading, error, refresh } = useDashboard(user?.id);
  const entitlement = useEntitlement({
    isPro: data?.isPro ?? null,
    trialActive: data?.trialActive ?? null,
    loading,
  });
  const aiWorkoutAccess = hasUser ? entitlement.can('ai_workout') : null;
  const mealPlannerAccess = hasUser ? entitlement.can('meal_planner') : null;
  const workoutLibraryAccess = hasUser
  ? entitlement.can('workout_library') === true
    ? true
    : false
  : null;
  const weeklyWorkoutAccess = hasUser && entitlement.can('free_weekly_workout') === true;
  const trendsAccess = entitlement.can('trends');
  const accountDate = checkInDate(data?.checkInCalendar);
  const { data: fitnessSummary, refresh: refreshSummary } = useFitnessSummary(
    standalone ? user?.id : undefined,
    accountDate,
  );
  const fitnessLibrary = useFitnessLibrary(user?.id, standalone, standalone, false);
  const refreshLibrary = fitnessLibrary.refresh;
  const refreshInFlight = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const [healthSyncError, setHealthSyncError] = useState<string | null>(null);

  useEffect(() => {
    setHealthSyncError(null);
  }, [user?.id]);
  const [selectedWorkoutId, setSelectedWorkoutId] = useState<string | null>(null);
  const [workoutLibraryOpen, setWorkoutLibraryOpen] = useState(false);
  useEffect(() => {
    if (!standalone || !openWorkoutLibrary) return;
    setWorkoutLibraryOpen(true);
    tabNavigation.setParams({ openWorkoutLibrary: undefined });
  }, [tabNavigation, openWorkoutLibrary, standalone]);
  const [accessCheckAttempted, setAccessCheckAttempted] = useState(false);
  const checkEntitlement = useCallback(async () => {
    setAccessCheckAttempted(true);
    await refresh();
  }, [refresh]);
  const availableWorkouts = useMemo(
    () => workoutLibraryAccess === true
      ? fitnessLibrary.workouts
      : weeklyWorkoutAccess
        ? fitnessLibrary.workouts.filter((workout) => workout.source === 'admin' && (
          workout.access_level === 'free' || workout.id === fitnessLibrary.weeklyWorkout?.id
        ))
        : [],
    [fitnessLibrary.weeklyWorkout?.id, fitnessLibrary.workouts, weeklyWorkoutAccess, workoutLibraryAccess],
  );
  const libraryProblem = fitnessLibrary.libraryError
    ?? (workoutLibraryAccess === true ? null : fitnessLibrary.assignmentError);
  const libraryEmptyKnown = fitnessLibrary.hasLoaded
    && (workoutLibraryAccess === true || (workoutLibraryAccess === false && fitnessLibrary.assignmentKnown));
  const selectedWorkout = useMemo(
    () => workoutLibraryAccess !== true ? fitnessLibrary.weeklyWorkout
      : availableWorkouts.find((workout) => workout.id === selectedWorkoutId)
      ?? fitnessLibrary.weeklyWorkout
      ?? (workoutLibraryAccess === true ? availableWorkouts.find((workout) => workout.source === 'admin') : null)
      ?? null,
    [availableWorkouts, fitnessLibrary.weeklyWorkout, selectedWorkoutId, workoutLibraryAccess],
  );
  const moveCount = selectedWorkout?.exercises?.length ?? 0;
  const moveCountLabel = formatMoveCount(moveCount);
  const workoutName = selectedWorkout?.title.trim()
    ?? (fitnessLibrary.assignmentKnown ? 'No featured workout this week' : 'Your workout this week');
  const workoutMeta = selectedWorkout
    ? `${moveCountLabel} · ${selectedWorkout.duration_mins} min · ${EQUIPMENT_LABEL[selectedWorkout.equipment]}`
    : moveCountLabel;

  const requireAuth = useCallback(() => navigation.navigate('Login'), [navigation]);
  const openActiveWorkout = useCallback(
    () => navigation.navigate('ActiveWorkout', selectedWorkout?.id ? { workoutId: selectedWorkout.id } : undefined),
    [navigation, selectedWorkout?.id],
  );
  const generatedWorkout = useMemo(
    () => aiWorkoutAccess === true
      ? fitnessLibrary.workouts.find((workout) => workout.source === 'ai_generated') ?? null
      : null,
    [aiWorkoutAccess, fitnessLibrary.workouts],
  );
  const openAIWorkout = useCallback(
    () => navigation.navigate('AIWorkout', generatedWorkout ? { workoutId: generatedWorkout.id } : undefined),
    [generatedWorkout, navigation],
  );
  const openMealPlanner = useCallback(() => navigation.navigate('MealPlanner'), [navigation]);

  const onRefresh = useCallback(async () => {
    if (refreshInFlight.current) return;
    refreshInFlight.current = true;
    setRefreshing(true);
    setHealthSyncError(null);
    try {
      if (user?.id) {
        try {
          if (Platform.OS === 'android') {
            await syncHealthConnectIfConnected(user.id, { force: true, days: 7 });
          } else if (Platform.OS === 'ios') {
            await syncAppleHealthIfConnected(user.id, { force: true, days: 7 });
          }
        } catch {
          setHealthSyncError("Couldn't sync your health data. Pull down to try again.");
        }
      }
      await refresh();
      await Promise.all([
        ...(standalone
          ? [refreshSummary(), refreshLibrary()]
          : []),
      ]);
    } finally {
      refreshInFlight.current = false;
      setRefreshing(false);
    }
  }, [refresh, refreshLibrary, refreshSummary, standalone, user?.id]);
  const openTdee = useCallback(() => {
    navigation.navigate('TDEECalculator');
  }, [navigation]);

  const stats = useMemo(
    () => standalone
      ? [
          { label: 'WORKOUTS', value: hasUser && fitnessSummary.monthWorkouts > 0 ? String(fitnessSummary.monthWorkouts) : 'Start one' },
          { label: 'WEIGHT', value: hasUser ? fitnessSummary.weightDisplay ?? 'Log yours' : 'Log yours' },
          { label: 'STEPS TODAY', value: hasUser ? fitnessSummary.stepsDisplay ?? 'Log steps' : 'Log steps' },
          {
            label: 'ACTIVE TODAY',
            value: hasUser ? fitnessSummary.activeDisplay ?? 'Get moving' : 'Get moving',
          },
        ]
      : [
          { label: 'WORKOUTS', value: hasUser && data && data.monthWorkouts > 0 ? String(data.monthWorkouts) : 'Start one' },
          { label: 'WEIGHT', value: data?.weightDisplay ?? 'Log yours' },
          { label: 'LAST SESSION', value: data?.featuredWorkoutMeta ?? 'Log one' },
          {
            label: 'ACTIVE',
            value: hasUser && (data?.activeTodayMin ?? 0) > 0 ? `${data?.activeTodayMin} min` : 'Get moving',
          },
        ],
    [data, fitnessSummary, hasUser, standalone],
  );

  return (
    <PillarScreen
      ringsActions
      loading={loading && !data}
      preserveContentOnRefresh
      skeleton={<PillarSkeleton cards={3} />}
      refreshing={refreshing}
      onRefresh={hasUser ? onRefresh : undefined}
      error={data ? null : error}
      errorMessage="We couldn't bring in your body, activity and nutrition data. Try again in a moment."
      dashboardSection={dashboardSection}
      onSelectDashboardSection={onSelectDashboardSection}
    >

      <FadeInView>
        <DashboardSectionHeading title="Body" subtitle="Build strength, stay active and fuel your body with the right nutrition." data={data} highlight="body" />
      </FadeInView>


      <FadeInView delay={120}>
        {standalone ? (
          <BodyActionCard
            eyebrow={workoutLibraryAccess === true ? 'Available workout' : 'This week’s free workout'}
            title={workoutName}
            description={selectedWorkout
              ? workoutMeta
              : fitnessLibrary.assignmentKnown
                ? 'No workout has been assigned yet. Check back after Admin schedules this week’s workout.'
                : fitnessLibrary.isOffline
                  ? 'This week’s workout is not available offline yet.'
                  : null}
            icon="play"
            actionLabel="Start workout"
            onPress={selectedWorkout ? (hasUser ? openActiveWorkout : requireAuth) : undefined}
            badge={selectedWorkout ? <TagPill label={FOCUS_LABEL[selectedWorkout.focus]} /> : null}
          >
            {!selectedWorkout && !fitnessLibrary.assignmentKnown && fitnessLibrary.loading ? (
              <PillarSkeleton cards={1} />
            ) : null}
          </BodyActionCard>
        ) : (
          <BodyActionCard
            eyebrow="Latest workout"
            title={data?.featuredWorkoutTitle ?? 'Your next workout'}
            description={data?.featuredWorkoutTitle
              ? data.featuredWorkoutMeta ?? 'Latest logged session'
              : 'Log your first workout to populate this card.'}
            icon="play"
          />
        )}
      </FadeInView>

      <FadeInView delay={90}>
        <View className="rounded-[24px] bg-surface p-[20px] gap-sm">
        <View className="flex-row items-center justify-between gap-sm mb-md">
          <SectionHeader title="This week" className="flex-shrink" />
          {standalone && fitnessSummary.latestLoggedDate ? (
            <Text className="font-heading-semibold text-tertiary-text text-[11px] tracking-[1px] uppercase text-right">
              Last logged {fitnessSummary.latestLoggedDate}
            </Text>
          ) : null}
        </View>
        <Section>
          <MiniBarChart
            values={data?.bodyWeekSeries ?? EMPTY_BODY_WEEK}
            labels={MOOD_WEEK_LABELS}
            maxValue={4}
            height={72}
          />
          {data &&
            data.bodyWeekSeries.every((value) => value === 0) &&
            !fitnessSummary.importedWorkouts?.length ? (
            <Text className="font-body text-white text-[14px] leading-[20px] mt-sm">
              Your weekly activity will appear here as you complete workouts.
            </Text>
          ) : null}

          {hasUser && standalone &&
            fitnessSummary.importedWorkouts &&
            fitnessSummary.importedWorkouts.length > 0 ? (
            <View className="gap-sm mt-md">
              <Text className="font-heading-semibold text-subtle text-[13px]">
                Imported workouts
              </Text>

              {fitnessSummary.importedWorkouts.map(workout => {
                const started = new Date(workout.started_at);
                const dateLabel = started.toLocaleDateString('en-GB', {
                  timeZone: 'Europe/London',
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                });
                const timeLabel = started.toLocaleTimeString('en-GB', {
                  timeZone: 'Europe/London',
                  hour: '2-digit',
                  minute: '2-digit',
                });
                const durationLabel = workout.duration_seconds < 60
                  ? `${workout.duration_seconds} sec`
                  : `${Math.round(workout.duration_seconds / 60)} min`;

                return (
                  <View
                    key={`${workout.provider}:${workout.native_record_id}`}
                    className="rounded-[16px] bg-surface-raised px-[14px] py-[12px] gap-[4px]"
                  >
                    <View className="flex-row items-center justify-between gap-sm">
                      <Text className="font-heading-semibold text-white text-[15px] flex-1">
                        {workout.activity_type}
                      </Text>
                      <Text className="font-heading-semibold text-white text-[14px]">
                        {durationLabel}
                      </Text>
                    </View>
                    <Text className="font-body text-subtle text-[12px]">
                      {dateLabel} · {timeLabel}
                    </Text>
                    <Text className="font-body text-subtle text-[12px]">
                      {workout.provider === 'apple_health'
                        ? 'Apple Health'
                        : 'Health Connect'}
                    </Text>
                  </View>
                );
              })}
            </View>
          ) : null}
        </Section>
        </View>
      </FadeInView>

      <FadeInView delay={110}>
        <Surface className="gap-md">
          <Text className="font-heading-bold text-subtle text-[13px] tracking-[2px] uppercase">Activity overview</Text>
          <View className="gap-[8px]">
            {[stats.slice(0, 2), stats.slice(2, 4)].map((row, index) => (
              <View key={index} className="flex-row gap-[8px]">
                {row.map(stat => (
                  <View
                    key={stat.label}
                    style={{ borderCurve: 'continuous', flex: 1, minWidth: 0 }}
                    className="min-h-[96px] items-center justify-center rounded-[16px] bg-surface-raised px-[10px] py-[12px] gap-[4px]"
                  >
                    <Text
                      className={stat.label === 'LAST SESSION'
                        ? 'font-body text-white text-[15px] leading-[20px] text-center'
                        : 'font-heading text-white text-[26px] leading-[30px] text-center'}
                    >
                      {stat.value}
                    </Text>
                    <Text className="font-body text-subtle text-[12px] leading-[16px] text-center">
                      {stat.label}
                    </Text>
                  </View>
                ))}
              </View>
            ))}
          </View>
        </Surface>
      </FadeInView>

      {standalone && hasUser && fitnessSummary.monthWorkouts > 0 && trendsAccess === false ? (
        <FadeInView delay={115}>
          <ProUpgradeSection
            moment={PRO_MOMENTS.progressTrends}
            source="progressTrends"
            feature="trends"
            userId={user?.id}
            lead={`${fitnessSummary.monthWorkouts} ${fitnessSummary.monthWorkouts === 1 ? 'workout' : 'workouts'} logged this month. Want to see how your Body score has changed?`}
            onPress={() => navigateToProSubscription(navigation, 'progressTrends', 'Body progress trends', user?.id, 'lock', 'trends')}
            size="sm"
          />
        </FadeInView>
      ) : null}



            {standalone ? (
        <FadeInView delay={165}>
          <View>
            <Pressable
              onPress={() => setWorkoutLibraryOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="Open Workout Library"
              className="flex-row items-center gap-md rounded-[24px] bg-surface p-[20px] active:opacity-80"
            >
              <View className="h-[44px] w-[44px] rounded-full bg-surface-raised items-center justify-center">
                <Feather name="play" size={22} color={colors.lime} />
              </View>
              <View className="flex-1">
                <Text className="font-heading-bold text-white text-[16px] uppercase">Workout Library</Text>
                <Text className="font-body text-white text-[14px] leading-[20px] mt-xs">
                  Browse all available workouts
                </Text>
              </View>
              <Feather name="chevron-right" size={20} color={colors.lime} />
            </Pressable>
          </View>
        </FadeInView>
      ) : null}

      {standalone ? (
        <Modal
          visible={workoutLibraryOpen}
          animationType="slide"
          presentationStyle="fullScreen"
          onRequestClose={() => setWorkoutLibraryOpen(false)}
        >
          <SafeAreaView edges={['top', 'left', 'right', 'bottom']} className="flex-1 bg-dark">
            <View className="flex-row items-center justify-between gap-md px-[20px] pt-md pb-md">
              <View className="flex-1">
                <Text className="font-heading-bold text-white text-[22px] uppercase">Workout Library</Text>
              </View>
              <Pressable
                onPress={() => setWorkoutLibraryOpen(false)}
                accessibilityRole="button"
                accessibilityLabel="Close Workout Library"
                hitSlop={12}
                className="h-[44px] w-[44px] rounded-full border border-track bg-surface-raised items-center justify-center"
              >
                <Feather name="x" size={20} color={colors.text} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 40 }}>
              <View className="flex-row items-center justify-between gap-sm mb-md">
                <Text className="font-heading-bold text-muted-text text-[11px] tracking-[1px] uppercase flex-1">
                  {!hasUser ? 'Log in to view available workouts' : workoutLibraryAccess === true ? 'All available workouts' : workoutLibraryAccess === false ? 'Free and featured workouts' : 'Checking access'}
                </Text>
                {hasUser && libraryEmptyKnown ? <TagPill label={`${availableWorkouts.length} shown`} tone="outline" /> : null}
              </View>
              {availableWorkouts.length === 0 ? (
                !hasUser ? (
                  <Text className="font-body text-muted-text">Log in to see workouts available to your account.</Text>
                ) : workoutLibraryAccess === null ? null : fitnessLibrary.loading ? (
                  <View className="gap-sm py-sm">
                    {[0, 1, 2].map((item) => <View key={item} className="h-[84px] rounded-[24px] bg-surface" />)}
                  </View>
                ) : libraryProblem && !fitnessLibrary.isOffline ? (
                  // The screen toast is muted while this sheet is open, so the sheet states the failure itself.
                  <View className="py-md gap-sm">
                    <Text className="font-body text-muted-text text-[14px] leading-[19px]">{libraryProblem}</Text>
                    <LimeButton label="Try again" onPress={() => void refreshLibrary()} />
                  </View>
                ) : (
                  <View className="py-md">
                    <Text className="font-body text-muted-text text-[14px] leading-[19px]">
                      {fitnessLibrary.isOffline
                        ? 'No saved workouts are available here. Connect to the internet and try again.'
                        : !libraryEmptyKnown
                          ? 'Your workout library could not be confirmed. Please try again.'
                          : workoutLibraryAccess === false
                            ? 'No Free workouts are available yet.'
                            : 'No workouts are available yet.'}
                    </Text>
                    {!fitnessLibrary.isOffline && !libraryEmptyKnown ? <LimeButton label="Retry" onPress={() => void refreshLibrary()} /> : null}
                  </View>
                )
              ) : (
                <View className="gap-sm">
                  {availableWorkouts.map((workout) => {
                    const selected = selectedWorkout?.id === workout.id;
                    return (
                      <Pressable
                        key={workout.id}
                        onPress={() => {
                          setSelectedWorkoutId(workout.id);
                          setWorkoutLibraryOpen(false);
                          navigation.navigate('ActiveWorkout', { workoutId: workout.id });
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={`Select ${workout.title}`}
                        accessibilityState={{ selected }}
                        style={{ padding: 16, borderCurve: "continuous" }} className={`rounded-[24px] border active:opacity-80 ${
                          selected ? 'border-lime/50 bg-surface' : 'border-track bg-surface'
                        }`}
                      >
                        <View style={{ columnGap: 14 }} className="flex-row items-center">
                          <View style={{ flex: 1, minWidth: 0, rowGap: 8 }}>
                            <Text className="font-heading-bold text-white text-[16px] leading-[22px] uppercase">
                              {workout.title}
                            </Text>
                            <Text className="font-body text-subtle text-[13px] leading-[19px]">
                              {workout.duration_mins} min · {EQUIPMENT_LABEL[workout.equipment]} · {FOCUS_LABEL[workout.focus]}
                            </Text>
                          </View>
                          <View
                            accessible={false}
                            className="h-[44px] w-[44px] shrink-0 rounded-full bg-lime items-center justify-center"
                          >
                            <Feather name="play" size={20} color={colors.dark} />
                          </View>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </ScrollView>
          </SafeAreaView>
        </Modal>
      ) : null}
      {standalone ? (
        <FadeInView delay={190}>
          {aiWorkoutAccess === true ? (
            <BodyActionCard
              eyebrow="AI workout"
              title="Built around your day"
              description="Choose your time, equipment and focus. Generate a workout you can start immediately."
              icon="ai"
              actionLabel={generatedWorkout ? 'View workout' : 'Generate workout'}
              onPress={openAIWorkout}
              badge={entitlement.trialActive === true ? <ProBadge variant="trial" /> : null}
            />
          ) : aiWorkoutAccess === false ? (
            <BodyProLockedCard
              eyebrow="AI Workout"
              title="Built around your day."
              description="Choose your time, equipment and focus. Generate a workout you can start immediately."
              preview={require('../assets/body-ai-workout-blurred-preview.png')}
              previewLabel="Blurred preview of Pro AI workout features"
              source="aiWorkout"
              feature="ai_workout"
              userId={user?.id}
              buttonLabel="Unlock AI workouts →"
              onUnlock={() => navigateToProSubscription(navigation, 'aiWorkout', 'AI Workout', user?.id, 'lock', 'ai_workout')}
            />
          ) : !hasUser ? (
            <BodyProLockedCard
              eyebrow="AI Workout"
              title="Built around your day."
              description="Choose your time, equipment and focus. Generate a workout you can start immediately."
              preview={require('../assets/body-ai-workout-blurred-preview.png')}
              previewLabel="Blurred preview of Pro AI workout features"
              source="aiWorkout"
              feature="ai_workout"
              buttonLabel="Log in to continue →"
              trackLockView={false}
              onUnlock={requireAuth}
            />

          ) : (
            <BodyActionCard
              eyebrow="AI workout"
              title="Built around your day"
              description="Choose your time, equipment and focus. Generate a workout you can start immediately."
              icon="ai"
              actionLabel={loading ? 'Checking access' : 'Check access'}
              onPress={() => void checkEntitlement()}
              loading={loading}
            >
              <InlineFormError message={accessCheckAttempted ? entitlement.verificationMessage : null} />
            </BodyActionCard>
          )}
        </FadeInView>
      ) : null}

      <FadeInView delay={210}>
        <BodyActionCard
          eyebrow="Health overview"
          title="Daily Health Data"
          description="View your steps, sleep and workouts."
          icon="activity"
          actionLabel="View health data"
          onPress={() => navigation.navigate('DailyHealthData')}
        >
          <GlobalErrorToastReporter message={healthSyncError} />
        </BodyActionCard>
      </FadeInView>

      {standalone ? (
        <FadeInView delay={225}>
          {mealPlannerAccess === true ? (
            <BodyActionCard
              eyebrow="Meal planner"
              title="Eat like you train"
              description="A personalised 5-day plan with recipes, macros and a shopping list — built around your goals."
              icon="shopping-cart"
              actionLabel="Open meal planner"
              onPress={openMealPlanner}
              badge={entitlement.trialActive === true ? <ProBadge variant="trial" /> : null}
            />
          ) : mealPlannerAccess === false ? (
            <BodyProLockedCard
              eyebrow="Meal Planner"
              title="Eat like you train."
              description="A personalised 5-day plan with recipes, macros and a shopping list — built around your goals."
              preview={require('../assets/body-meal-planner-blurred-preview.png')}
              previewLabel="Blurred decorative day-of-meals preview"
              source="meal_planner"
              feature="meal_planner"
              userId={user?.id}
              buttonLabel="Unlock meal planner →"
              onUnlock={() => navigateToProSubscription(navigation, 'meal_planner', 'Meal Planner', user?.id, 'lock')}
            />
          ) : !hasUser ? (
            <BodyProLockedCard
              eyebrow="Meal Planner"
              title="Eat like you train."
              description="A personalised 5-day plan with recipes, macros and a shopping list — built around your goals."
              preview={require('../assets/body-meal-planner-blurred-preview.png')}
              previewLabel="Blurred decorative day-of-meals preview"
              source="meal_planner"
              feature="meal_planner"
              buttonLabel="Log in to continue →"
              trackLockView={false}
              onUnlock={requireAuth}
            />

          ) : (
            <BodyActionCard
              eyebrow="Meal planner"
              title="Eat like you train"
              description="A personalised 5-day plan with recipes, macros and a shopping list — built around your goals."
              icon="shopping-cart"
              actionLabel={loading ? 'Checking access' : 'Check access'}
              onPress={() => void checkEntitlement()}
              loading={loading}
            >
              <InlineFormError message={accessCheckAttempted ? entitlement.verificationMessage : null} />
            </BodyActionCard>
          )}
        </FadeInView>
      ) : null}

      {standalone && workoutLibraryAccess === false ? (
        <FadeInView delay={230}>
          <ProUpgradeSection
            moment={PRO_LOCKS.trainingPlans}
            source="workout_library"
            feature="workout_library"
            userId={user?.id}
            onPress={() => navigateToProSubscription(navigation, 'workout_library', 'Workout library', user?.id, 'lock')}
            size="sm"
          />
        </FadeInView>
      ) : null}

      <FadeInView delay={240}>
        <BodyActionCard
          eyebrow="Calorie calculator"
          title="Know your number"
          description="Find the daily calories your body needs to perform, recover and feel like yourself."
          icon="calculator"
          actionLabel="Calculate daily calories"
          onPress={openTdee}
        />
      </FadeInView>

      <ManualActivitySection pillar="body" rings userId={user?.id} />
    </PillarScreen>
  );
}
