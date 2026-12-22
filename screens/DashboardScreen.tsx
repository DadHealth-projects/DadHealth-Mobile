import { initialCheckInPending, finishInitialCheckIn, firstRunTourPending, finishFirstRunTour } from '../lib/onboardingHandoff';
import FirstRunTour from '../components/onboarding/FirstRunTour';
import { useNotificationPresentation } from '../contexts/NotificationInboxContext';
import { confirmNotificationPresentation, notificationOperationFamily } from '../lib/pushNotifications';
import { checkInDate } from '../lib/checkInCalendar';
import React, { useCallback, useContext, useLayoutEffect, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { User } from '@supabase/supabase-js';
import { useIsFocused, useNavigation, useRoute, type NavigationProp } from '@react-navigation/native';

import AppTopBar from '../components/AppTopBar';
import type { DashboardSection } from '../components/AccountSheet';
import ChallengeCard from '../components/dashboard/ChallengeCard';
import CheckInFollowUp from '../components/dashboard/CheckInFollowUp';
import PushPrePermissionPrompt from '../components/PushPrePermissionPrompt';
import { setPushModalBlocked } from '../lib/pushNotifications';
import { subscribeOfflineSync } from '../lib/offlineStorage';
import DailyCheckInModal from '../components/dashboard/DailyCheckInModal';
import GlobalErrorToastReporter from '../components/GlobalErrorToastReporter';
import BadgeCelebration from '../components/dashboard/BadgeCelebration';
import TodayScoreRings from '../components/dashboard/TodayScoreRings';
import HealthSnapshotCard from '../components/dashboard/HealthSnapshotCard';
import SectionLabel from '../components/ui/SectionLabel';
import Surface from '../components/ui/Surface';
import FadeInView from '../components/FadeInView';
import GreetingHeader from '../components/dashboard/GreetingHeader';
import HomeSkeleton from '../components/skeleton/HomeSkeleton';
import ScoreDetailSheet from '../components/dashboard/ScoreDetailSheet';
import RemindersList from '../components/dashboard/RemindersList';
import ScreenTransition from '../components/ScreenTransition';
import StreakCard from '../components/dashboard/StreakCard';
import SupportingTools, { type SupportingTool } from '../components/dashboard/SupportingTools';
import TodayFocusCard from '../components/dashboard/TodayFocusCard';
import WeeklyReportSheet from '../components/dashboard/WeeklyReportSheet';
import { createReportFocusGate, reportFocus } from '../lib/weeklyReportPresentation';
import { useStreakStatus } from '../hooks/useStreakStatus';
import WeeklyReportCard from '../components/dashboard/WeeklyReportCard';
import { BiometricPresentationContext } from '../components/BiometricEnrollmentModal';
import { useAuth } from '../contexts/AuthContext';
import { refreshDashboardForUser, useDashboard } from '../hooks/useDashboard';
import { useDailyHealthBreakdown } from '../hooks/useDailyHealthBreakdown';
import { useTabBarClearance } from '../navigation/tabBarLayout';
import { useFitnessLibrary } from '../hooks/useFitnessLibrary';
import { useCookTogetherRecipes } from '../hooks/useCookTogetherRecipes';
import { useEntitlement } from '../hooks/useEntitlement';
import { useNetworkStatus } from '../contexts/NetworkContext';
import { useUpgradeMomentManager } from '../contexts/UpgradeMomentContext';
import { CAPS } from '../lib/dashboardCaps';
import { supabase } from '../lib/supabase';
import {
  getDashboardScore,
  getScoreBreakdown,
} from '../lib/dashboard.utils';
import dailyCheckInPrompt, { type DailyCheckInPromptState } from '../lib/dailyCheckInPrompt.js';
import type { CheckInAction } from '../lib/checkInRecommendation';
import CrisisSupportSheet from '../components/CrisisSupportSheet';
import { navigateToProSubscription } from '../lib/proNavigation';
import { DASHBOARD_GREETING_FALLBACK, greetingFirstName } from '../lib/userDisplay';
import { isReportWeek } from '../lib/weeklyReport';
import { useWeeklyReport } from '../hooks/useWeeklyReport';
import { colors } from '../theme';
import BondScreen from './BondScreen';
import CommunityScreen from './CommunityScreen';
import FitnessScreen from './FitnessScreen';
import MindScreen from './MindScreen';
import type { AppStackParamList } from '../navigation/AppNavigator';
import TodayWorkoutCard from '../components/dashboard/TodayWorkoutCard';

const FOCUS_PILLAR_LABEL = { checkin: 'Check-in', mind: 'Mind', body: 'Body', bond: 'Bond' } as const;
const attemptedCheckInPromptSessions = new Set<string>();

/** Signed-in dashboard screen, kept separate from the public Home experience. */
export default function DashboardScreen({
  openScoreDetail = false,
  onScoreDetailRequestConsumed,
  openWeeklyReport,
  onWeeklyReportRequestConsumed,
  openDailyCheckIn: requestedCheckIn = false,
  onDailyCheckInRequestConsumed,
}: {
  openScoreDetail?: boolean;
  onScoreDetailRequestConsumed?: () => void;
  openWeeklyReport?: string;
  onWeeklyReportRequestConsumed?: () => void;
  openDailyCheckIn?: boolean;
  onDailyCheckInRequestConsumed?: () => void;
}) {
  const { user } = useAuth();
  const [activeSection, setActiveSection] = useState<DashboardSection>('HOME');
  const [foregroundSessionId, setForegroundSessionId] = useState(0);

  useEffect(() => {
    let previousState = AppState.currentState;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && previousState !== 'active') {
        setForegroundSessionId((sessionId) => sessionId + 1);
      }
      previousState = state;
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (openWeeklyReport || requestedCheckIn || openScoreDetail) setActiveSection('HOME');
  }, [openWeeklyReport, requestedCheckIn, openScoreDetail]);

  if (!user?.id) return null;

  const sectionProps = {
    dashboardSection: activeSection,
    onSelectDashboardSection: setActiveSection,
  };

  let screen: React.ReactNode;
  if (activeSection === 'FITNESS') screen = <FitnessScreen {...sectionProps} />;
  else if (activeSection === 'MIND') screen = <MindScreen {...sectionProps} />;
  else if (activeSection === 'BOND') screen = <BondScreen {...sectionProps} />;
  else if (activeSection === 'COMMUNITY') screen = <CommunityScreen {...sectionProps} />;
  else screen = (
    <DashboardScreenContent
      key={user.id}
      user={user}
      foregroundSessionId={foregroundSessionId}
      activeSection={activeSection}
      onSelectSection={setActiveSection}
      openScoreDetail={openScoreDetail || activeSection === 'PROGRESS'}
      openDailyCheckIn={requestedCheckIn}
      onDailyCheckInRequestConsumed={onDailyCheckInRequestConsumed}
      openWeeklyReport={openWeeklyReport}
      onWeeklyReportRequestConsumed={onWeeklyReportRequestConsumed}
      onScoreDetailRequestConsumed={onScoreDetailRequestConsumed}
    />
  );

  return <ScreenTransition key={activeSection}>{screen}</ScreenTransition>;
}

/**
 * Member dashboard — every feature of the web dashboard Home
 * (`dashboardPreview/HomeScreen.tsx` + the streak from its Sidebar), laid out as
 * Mockup 1: hero opener → lime score-ring card with the 5-emotion check-in
 * inside it → the remaining features as native cards.
 */
export function DashboardScreenContent({
  user,
  foregroundSessionId,
  activeSection = 'HOME',
  onSelectSection,
  openScoreDetail = false,
  onScoreDetailRequestConsumed,
  openWeeklyReport,
  onWeeklyReportRequestConsumed,
  openDailyCheckIn: requestedCheckIn = false,
  onDailyCheckInRequestConsumed,
}: {
  user: User;
  foregroundSessionId: number;
  activeSection?: DashboardSection;
  onSelectSection?: (section: DashboardSection) => void;
  openScoreDetail?: boolean;
  onScoreDetailRequestConsumed?: () => void;
  openWeeklyReport?: string;
  onWeeklyReportRequestConsumed?: () => void;
  openDailyCheckIn?: boolean;
  onDailyCheckInRequestConsumed?: () => void;
}) {
  const { pendingBiometricEnrollment: enrollment } = useAuth();
  const { presented: biometricPresented, setDashboardBusy } = useContext(BiometricPresentationContext);
  const pendingBiometricEnrollment = Boolean(enrollment) || biometricPresented;
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  const isFocused = useIsFocused();
  const route = useRoute();
  const notificationOperation = (route.params as {notificationOperation?:string}|undefined)?.notificationOperation;
  const { requestMoment } = useUpgradeMomentManager();
  const { data, loading, error: dashboardError, syncError, checkingIn, refresh, saveCheckIn } = useDashboard(user.id);
  // Shares the owner/generation-keyed health cache with Body and Daily Health.
  const dailyHealth = useDailyHealthBreakdown(user.id);
  const bottomClearance = useTabBarClearance();
  const weeklyWorkoutState = useFitnessLibrary(user.id, activeSection === 'HOME', activeSection === 'HOME' && isFocused);
  const cookTogetherState = useCookTogetherRecipes(user.id, true);
  const {
    weeklyWorkout,
    assignmentKnown,
    loading: workoutLoading,
    error: workoutError,
    refresh: refreshWeeklyWorkout,
  } = weeklyWorkoutState;
  const {
    weeklyRecipe,
    assignmentKnown: recipeAssignmentKnown,
    loading: recipeLoading,
    weeklyRecipeError,
    refresh: refreshCookTogether,
  } = cookTogetherState;
  const entitlement = useEntitlement({
    isPro: data?.isPro ?? null,
    trialActive: data?.trialActive ?? null,
    loading,
  });
  const buildMyPlanAccess = entitlement.can('mind_plan');
  const scoreInsightsAccess = entitlement.can('score_insights');
  const weeklyReportAccess = entitlement.can('weekly_report');
  const streakFreezeAccess = entitlement.can('streak_freeze');
  const { dismissToast, isOffline } = useNetworkStatus();
  const [checkInModalOpen, setCheckInModalOpen] = useState(false);
  const [crisisOpen, setCrisisOpen] = useState(false);
  const showCrisisSupportDetails = () => setCrisisOpen(true);
  const [scoreSheetOpen, setScoreSheetOpen] = useState(false);
  const [checkInNativePresented, setCheckInNativePresented] = useState(false);
  // First-run tour: blocks other prompts until its native sheet has fully gone.
  const [tourVisible, setTourVisible] = useState(() => firstRunTourPending(user.id));
  const [tourNativePresented, setTourNativePresented] = useState(false);
  const startCheckInAfterTour = useRef(false);
  const tourBusy = tourVisible || tourNativePresented;
  const [scoreNativePresented, setScoreNativePresented] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportNativePresented, setReportNativePresented] = useState(false);
  const [permissionPresented, setPermissionPresented] = useState(false);

  // Give same-render requests a single presenter, including taps racing a storage read.
  const canPresentSheet = !biometricPresented && !tourBusy && !permissionPresented;
  const reportVisible = canPresentSheet && !scoreNativePresented && !checkInNativePresented && reportOpen;
  const checkInVisible = canPresentSheet && !reportOpen && !reportNativePresented && !scoreNativePresented && checkInModalOpen;
  const scoreVisible = canPresentSheet && !reportOpen && !reportNativePresented
    && !checkInModalOpen && !checkInNativePresented && scoreSheetOpen && Boolean(data);
  useEffect(() => { if (reportVisible && Platform.OS === 'ios') setReportNativePresented(true); }, [reportVisible]);
  useEffect(() => { if (checkInVisible && Platform.OS === 'ios') setCheckInNativePresented(true); }, [checkInVisible]);
  useEffect(() => { if (scoreVisible && Platform.OS === 'ios') setScoreNativePresented(true); }, [scoreVisible]);
  const [reportWeek, setReportWeek] = useState<string | undefined>();
  const reportUpgradePending = useRef<string | null>(null);
  const reportFocusGate = useRef(createReportFocusGate(user.id));
  const reportMounted = useRef(true);
  useEffect(() => {
    reportMounted.current = true;
    reportFocusGate.current = createReportFocusGate(user.id);
    return () => { reportMounted.current = false; reportUpgradePending.current = null; reportFocusGate.current.cancel(); };
  }, [user.id]);
  const scoreUpgradePending = useRef<string | null>(null);
  const [reminderMessage, setReminderMessage] = useState<string | null>(null);
  const [promptDecisionReadyKey, setPromptDecisionReadyKey] = useState<string | null>(null);
  const promptStateRef = useRef<DailyCheckInPromptState | null>(null);
  const promptSessionRequestKey = useRef<string | null>(null);
  const pendingPrompt = useRef<{ key: string; state: DailyCheckInPromptState } | null>(null);
  const refreshInFlight = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const todayDate = checkInDate(data?.checkInCalendar);
  const promptDecisionKey = `${user.id}:${todayDate}:${foregroundSessionId}`;
  const promptPresentation = useRef({ key: promptDecisionKey, visible: checkInVisible });
  promptPresentation.current = { key: promptDecisionKey, visible: checkInVisible };
  const dailyCheckInStorageKey = `dadhealth.daily-check-in-prompt.v2.${user.id}`;
  const checkedInToday = todayDate && data?.checkedInToday !== null
    ? data?.moodLogs.some(log => log.date === todayDate) ?? null : null;
  const waitForPromptDecision = Boolean(
    isFocused && activeSection === 'HOME' && checkedInToday === false &&
    !tourBusy && !checkInModalOpen && !requestedCheckIn && !scoreSheetOpen && !scoreNativePresented &&
    !checkInNativePresented && !reportOpen && !reportNativePresented && !openWeeklyReport &&
    !openScoreDetail && !pendingBiometricEnrollment &&
    !attemptedCheckInPromptSessions.has(promptDecisionKey) &&
    promptDecisionReadyKey !== promptDecisionKey,
  );
  const showHomeSkeleton =
  !data && loading && !dashboardError;

  const displayName = useMemo(
    () => greetingFirstName(data?.displayName, user),
    [data?.displayName, user],
  );
  const accountInitial = displayName === DASHBOARD_GREETING_FALLBACK ? undefined : displayName.charAt(0).toUpperCase();

  const score = useMemo(
    () =>
      getDashboardScore(
        {
          total_score: data?.totalScore ?? null,
          mind_score: data?.mindScore ?? null,
          body_score: data?.bodyScore ?? null,
          bond_score: data?.bondScore ?? null,
        },
        true,
      ),
    [data?.totalScore, data?.mindScore, data?.bodyScore, data?.bondScore],
  );

  const scoreItems = useMemo(() => {
    const breakdown = getScoreBreakdown(
      {
        mind_score: data?.mindScore ?? null,
        body_score: data?.bodyScore ?? null,
        bond_score: data?.bondScore ?? null,
      },
      Boolean(data),
    );
    const weakest = data?.weakestPillar;
    const allPillarsCritical = [breakdown.mind, breakdown.body, breakdown.bond]
      .every((value) => value === 5 || value === 10);
    const trends = [data?.mindWeekChange, data?.bodyWeekChange, data?.bondWeekChange];
    return [
      { label: 'Mind', value: breakdown.mind, trend: trends[0] ?? null, highlighted: weakest === 'mind', warning: allPillarsCritical && weakest === 'mind' },
      { label: 'Body', value: breakdown.body, trend: trends[1] ?? null, highlighted: weakest === 'body', warning: allPillarsCritical && weakest === 'body' },
      {
        label: 'Bond',
        value: breakdown.bond,
        trend: trends[2] ?? null,
        highlighted: weakest === 'bond',
        warning: allPillarsCritical && weakest === 'bond',
      },
    ];
  }, [data]);

  const scoreDetailItems = scoreItems;

  const reminders = useMemo(
    () => (data?.reminders ?? []).slice(0, CAPS.reminders),
    [data?.reminders],
  );

  const [permissionEligible, setPermissionEligible] = useState(false);
  const [permissionHandledFor, setPermissionHandledFor] = useState<string | null>(null);

useEffect(() => {
  if (!isFocused || isOffline || permissionEligible) return;

  let active = true;

  void (async () => {
    try {
      const result = await supabase
        .from('mood_logs')
        .select('id')
        .eq('user_id', user.id)
        .limit(1);

      if (active && !result.error && result.data?.length) {
        setPermissionEligible(true);
      }
    } catch {
      // Keep eligibility unconfirmed; a later focus/reconnect can recheck.
    }
  })();

  return () => {
    active = false;
  };
}, [isFocused, isOffline, permissionEligible, user.id]);
  useEffect(() => subscribeOfflineSync(event => {
    if (event.userId === user.id && event.kind === 'daily_checkin' && event.status === 'synced') setPermissionEligible(true);
  }), [user.id]);
  const handleCheckIn = useCallback(async ({ moodValue, energyLevel, connectionLevel, sleepHours }: {
    moodValue: number;
    energyLevel: number;
    connectionLevel: number;
    sleepHours: number | null;
  }) => {
    const result = await saveCheckIn(moodValue, energyLevel, connectionLevel, sleepHours);
    if (!result.error && !result.queued && !result.inFlight && reportMounted.current) setPermissionEligible(true);
    return result;
  }, [saveCheckIn]);

  const dashboardModalBusy = tourBusy || checkInModalOpen || checkInNativePresented || reportOpen || reportNativePresented
    || scoreSheetOpen || scoreNativePresented || permissionPresented || crisisOpen;
  const pushModalBusy = dashboardModalBusy || pendingBiometricEnrollment;
  // A late enrollment request must wait for a sheet already presented by Today.
  useLayoutEffect(() => {
    setDashboardBusy(dashboardModalBusy && !biometricPresented);
    return () => setDashboardBusy(false);
  }, [dashboardModalBusy, biometricPresented, setDashboardBusy]);
  useEffect(() => {
    setPushModalBlocked(pushModalBusy);
  }, [pushModalBusy]);
  useEffect(() => () => setPushModalBlocked(false), []);
  useEffect(() => {
    if (!requestedCheckIn || openWeeklyReport || !isFocused || pushModalBusy || loading || checkedInToday === null) return;
    onDailyCheckInRequestConsumed?.();
    if (checkedInToday === false) {
      pendingPrompt.current = null;
      setCheckInModalOpen(true);
    }
  }, [requestedCheckIn, openWeeklyReport, isFocused, pushModalBusy, loading, checkedInToday, onDailyCheckInRequestConsumed]);

  const todayFocus = useMemo(() => {
    if (data?.checkedInToday === null && data?.recommendedAction === 'checkin') return null;
    if (data?.recommendedAction === 'checkin') return 'checkin';
    if (data?.recommendedAction === 'mind_breathing') return 'mind';
    if (data?.recommendedAction === 'body_workout') return 'body';
    if (data?.recommendedAction === 'bond_present_mode') return 'bond';
    return null;
  }, [data?.bodyScore, data?.bondScore, data?.checkedInToday, data?.mindScore, data?.recommendedAction]);

  const latestReport = useWeeklyReport(user.id, weeklyReportAccess);
  const requestedReport = useWeeklyReport(
    user.id,
    weeklyReportAccess,
    reportWeek,
    reportOpen && Boolean(reportWeek),
  );
  const shownReport = reportWeek ? requestedReport : latestReport;
  const [reportDidShow, setReportDidShow] = useState(false);
  useNotificationPresentation(Boolean(data) && !loading, Boolean(dashboardError) && !data && !loading);
  useNotificationPresentation(checkedInToday === true && !loading && !pushModalBusy, false, 'check-in');
  useNotificationPresentation(reportOpen && reportDidShow && shownReport.report?.weekStart === reportWeek,
    reportOpen && reportDidShow && !shownReport.loading && (shownReport.empty || Boolean(shownReport.error)) && !shownReport.report, 'report');
  const liveStreak = useStreakStatus(user.id);
  useEffect(() => { if (checkedInToday) void liveStreak.refresh(); }, [checkedInToday, liveStreak.refresh]);
  useEffect(() => {
    // Retain the request while another native modal is visible. No forced dismissal.
    if (!isFocused || !openWeeklyReport || pushModalBusy) return;
    if (openWeeklyReport === 'latest') {
      setReportWeek(undefined);
      setReportOpen(true);
    } else if (isReportWeek(openWeeklyReport)) {
      setReportWeek(openWeeklyReport); setReportOpen(true);
    }
    onWeeklyReportRequestConsumed?.();
  }, [isFocused, openWeeklyReport, pushModalBusy, onWeeklyReportRequestConsumed]);

  // Read today's persisted pillar answers and legacy Stress for follow-up.
  const checkedInMood = useMemo(() => {
    const today = todayDate;
    return data?.moodLogs.find((log) => log.date === today)?.mood_value ?? 4;
  }, [data?.moodLogs, todayDate]);
  const checkedInEnergy = useMemo(() => {
    const today = todayDate;
    return data?.moodLogs.find((log) => log.date === today)?.energy_level ?? null;
  }, [data?.moodLogs, todayDate]);
  const checkedInConnection = useMemo(() => {
    const today = todayDate;
    return data?.moodLogs.find((log) => log.date === today)?.connection_level ?? null;
  }, [data?.moodLogs, todayDate]);
  const checkedInStress = useMemo(() => {
    const today = todayDate;
    return data?.moodLogs.find((log) => log.date === today)?.stress_level ?? null;
  }, [data?.moodLogs, todayDate]);

  const openCheckInAction = useCallback((action: CheckInAction) => {
    if (action === 'breathing') navigation.navigate('BreathingSession');
    else if (action === 'journal') navigation.navigate('Journal');
    else if (action === 'body') navigation.navigate('Tabs', { screen: 'Fit' });
    else if (action === 'support') showCrisisSupportDetails();
    else navigation.navigate('Tabs', { screen: 'Bond' });
  }, [navigation]);

  const openPro = useCallback((source: string, context: string, interaction: 'lock' | 'cta' | 'badge' = 'cta', feature = source) => {
    navigateToProSubscription(navigation, source, context, user.id, interaction, feature);
  }, [navigation, user.id]);

  const scoreDetailRequestHandled = useRef(false);
  const manualModalBlocked = pushModalBusy || !isFocused || requestedCheckIn || !!openWeeklyReport || openScoreDetail;
  const openScoreInsights = useCallback(() => {
    if (!manualModalBlocked) setScoreSheetOpen(true);
  }, [manualModalBlocked]);

  const openDailyCheckIn = useCallback(() => {
    if (manualModalBlocked) return;
    pendingPrompt.current = null;
    setPromptDecisionReadyKey(promptDecisionKey);
    setReminderMessage(null);
    setCheckInModalOpen(true);
  }, [promptDecisionKey, manualModalBlocked]);

  // "Start my check-in" opens it once the tour has fully closed; Skip leaves the ordinary first prompt to open it.
  useEffect(() => {
    if (!startCheckInAfterTour.current || pushModalBusy || crisisOpen
      || !isFocused || loading || checkedInToday === null
      || openWeeklyReport || openScoreDetail || requestedCheckIn) return;
    startCheckInAfterTour.current = false;
    if (checkedInToday === false) openDailyCheckIn();
  }, [pushModalBusy, crisisOpen, isFocused, loading, checkedInToday,
    openWeeklyReport, openScoreDetail, requestedCheckIn, openDailyCheckIn]);

  const confirmCheckInShown = useCallback(() => {
    if (!reportMounted.current || !promptPresentation.current.visible
      || promptPresentation.current.key !== promptDecisionKey) return;
    if (notificationOperationFamily(notificationOperation) === 'check-in') void confirmNotificationPresentation(notificationOperation, user.id);
    attemptedCheckInPromptSessions.add(promptDecisionKey);
    const pending = pendingPrompt.current;
    if (!pending || pending.key !== promptDecisionKey) return;
    pendingPrompt.current = null; // Repeated native onShow must count only once.
    promptStateRef.current = pending.state;
    void AsyncStorage.setItem(dailyCheckInStorageKey, JSON.stringify(pending.state)).catch(() => undefined);
  }, [promptDecisionKey, dailyCheckInStorageKey, notificationOperation, user.id]);

  useEffect(() => {
    if (initialCheckInPending(user.id) && !checkInModalOpen && !checkInNativePresented
      && attemptedCheckInPromptSessions.has(promptDecisionKey)) finishInitialCheckIn(user.id);
  }, [user.id, checkInModalOpen, checkInNativePresented, promptDecisionKey]);

  const initialCheckInAnswers = useMemo(() => {
    const today = todayDate;
    const log = data?.moodLogs.find((entry) => entry.date === today);
    return {
      moodValue: log?.mood_value ?? null,
      energyLevel: log?.energy_level ?? null,
      connectionLevel: log?.connection_level ?? null,
    };
  }, [data?.moodLogs, todayDate]);

  useEffect(() => {
    if (tourBusy || crisisOpen || !todayDate || !isFocused || activeSection !== 'HOME' || !data || checkedInToday === null || loading) return undefined;

    if (checkedInToday) {
      finishInitialCheckIn(user.id);
      setPromptDecisionReadyKey(promptDecisionKey);
      return undefined;
    }

    if (checkInModalOpen) {
      setPromptDecisionReadyKey(promptDecisionKey);
      return undefined;
    }

    if (reportOpen || reportNativePresented || checkInNativePresented || openWeeklyReport || scoreSheetOpen || scoreNativePresented || pendingBiometricEnrollment || openScoreDetail || permissionPresented || requestedCheckIn) {
      setPromptDecisionReadyKey(promptDecisionKey);
      return undefined;
    }

    if (attemptedCheckInPromptSessions.has(promptDecisionKey)) {
      setPromptDecisionReadyKey(promptDecisionKey);
      return undefined;
    }

    if (promptSessionRequestKey.current === promptDecisionKey) return undefined;

    promptSessionRequestKey.current = promptDecisionKey;
    let active = true;

    const applyDecision = (storedState: DailyCheckInPromptState) => {
      const decision = dailyCheckInPrompt.getNextDailyCheckInPrompt(
        storedState,
        user.id,
        todayDate,
        false,
      );
      promptStateRef.current = storedState;
      promptSessionRequestKey.current = null;
      setPromptDecisionReadyKey(promptDecisionKey);
      if (!decision.shouldShow || decision.reminderNumber === null) {
        attemptedCheckInPromptSessions.add(promptDecisionKey);
        return;
      }
      pendingPrompt.current = { key: promptDecisionKey, state: decision.state };

      setReminderMessage(dailyCheckInPrompt.dailyCheckInReminderCopy(decision.reminderNumber));
      setCheckInModalOpen(true);

    };

    const currentState = promptStateRef.current;
    if (currentState?.userId === user.id && currentState.date === todayDate) {
      applyDecision(currentState);
    } else {
      void AsyncStorage.getItem(dailyCheckInStorageKey)
        .then((rawState) => {
          if (!active) return;
          const storedState = dailyCheckInPrompt.parseDailyCheckInPromptState(rawState, user.id, todayDate);
          promptStateRef.current = storedState;
          applyDecision(storedState);
        })
        .catch(() => {
          if (!active) return;
          const emptyState = dailyCheckInPrompt.parseDailyCheckInPromptState(null, user.id, todayDate);
          promptStateRef.current = emptyState;
          applyDecision(emptyState);
        });
    }

    return () => {
      active = false;
      if (promptSessionRequestKey.current === promptDecisionKey) promptSessionRequestKey.current = null;
    };
  }, [tourBusy, crisisOpen, scoreNativePresented, activeSection, checkInModalOpen, dailyCheckInStorageKey, data, checkedInToday, isFocused, loading, openScoreDetail, pendingBiometricEnrollment, promptDecisionKey, reportOpen, reportNativePresented, checkInNativePresented, openWeeklyReport, scoreSheetOpen, todayDate, user.id, permissionPresented, requestedCheckIn]);

  useEffect(() => {
    if (openScoreDetail && data && !scoreDetailRequestHandled.current && isFocused && !pushModalBusy && !openWeeklyReport && !requestedCheckIn) {
      scoreDetailRequestHandled.current = true;
      setScoreSheetOpen(true);
      onScoreDetailRequestConsumed?.();
    } else if (!openScoreDetail) {
      scoreDetailRequestHandled.current = false;
    }
  }, [onScoreDetailRequestConsumed, openScoreDetail, data, isFocused, pushModalBusy, openWeeklyReport, requestedCheckIn]);

  const closeScoreSheet = useCallback(() => {
    setScoreSheetOpen(false);
    if (activeSection === 'PROGRESS') onSelectSection?.('HOME');
  }, [activeSection, onSelectSection]);

  const requestScoreUpgrade = useCallback(() => {
    if (scoreUpgradePending.current) return;
    scoreUpgradePending.current = user.id;
    setScoreSheetOpen(false);
  }, [user.id]);

  const finishScoreDismissal = useCallback(() => {
    if (!reportMounted.current) return;
    setScoreNativePresented(false);
    if (!scoreUpgradePending.current) return;
    const owner = scoreUpgradePending.current;
    scoreUpgradePending.current = null;
    if (owner !== user.id) return;
    openPro('score', 'Understand your score', 'lock', 'score_insights');
  }, [openPro, user.id]);

  const openCheckInPlan = useCallback(() => {
    if (buildMyPlanAccess === false) {
      requestMoment({
        id: 'checkIn', trigger: 'explicit', screen: route.key, feature: 'mind_plan',
        isPro: entitlement.isPro, trialActive: entitlement.trialActive,
        loading: entitlement.loading, featureAccess: buildMyPlanAccess,
        hasCompletedAction: Boolean(data?.checkedInToday), userId: user.id,
      });
    }
    else {
  navigation.navigate('Tabs', {
    screen: 'Mind',
    params: { openPersonalisedPlan: true },
  });
}
  }, [buildMyPlanAccess, data?.checkedInToday, entitlement.isPro, entitlement.loading, entitlement.trialActive, navigation, requestMoment, route.key, user.id]);

  // Let the existing permission prompt and native sheets finish first.
  useEffect(() => {
    if (!isFocused || activeSection !== 'HOME' || isOffline || pushModalBusy || crisisOpen
      || requestedCheckIn || openWeeklyReport || openScoreDetail || permissionHandledFor !== user.id
      || checkedInToday !== true || checkingIn || dashboardError || syncError || data?.entitlementReadFailed !== false
      || entitlement.loading || entitlement.isPro !== false || entitlement.trialActive !== false
      || scoreInsightsAccess !== false) return;

    let current = true;
    const key = 'dadhealth_score_prompt_v1.' + user.id;
    void AsyncStorage.getItem(key).then(seen => {
      if (!current || seen !== null) return;
      const shown = requestMoment({
        id: 'score', trigger: 'automatic', screen: route.key, feature: 'score_insights',
        userId: user.id, lockTapped: false, hasCompletedAction: checkedInToday,
        isPro: entitlement.isPro, trialActive: entitlement.trialActive,
        loading: entitlement.loading, featureAccess: scoreInsightsAccess,
      });
      if (shown) return AsyncStorage.setItem(key, 'shown');
    }).catch(() => { /* Storage unavailable. The manager still caps this session. */ });
    return () => { current = false; };
  }, [isFocused, activeSection, isOffline, pushModalBusy, crisisOpen, requestedCheckIn,
    openWeeklyReport, openScoreDetail, permissionHandledFor, user.id, checkedInToday, checkingIn,
    dashboardError, syncError, data?.entitlementReadFailed, entitlement.loading, entitlement.isPro, entitlement.trialActive,
    scoreInsightsAccess, requestMoment, route.key]);

  const openFocus = useCallback(() => {
    if (todayFocus === 'checkin') {
      openDailyCheckIn();
    } else if (todayFocus === 'mind') {
      navigation.navigate('BreathingSession');
    } else if (todayFocus === 'body') {
      if (weeklyWorkout?.id) navigation.navigate('ActiveWorkout', { workoutId: weeklyWorkout.id });
      else navigation.navigate('Tabs', { screen: 'Fit' });
    } else if (todayFocus === 'bond') {
      navigation.navigate('Tabs', {
        screen: 'Bond',
        params: { openPresentDad: String(Date.now()) }
      });
    }
  }, [navigation, openDailyCheckIn, todayFocus, weeklyWorkout?.id]);

  const focusContent = useMemo(() => {
    if (todayFocus === 'checkin') return {
      title: 'Check in with yourself',
      description: "Answer today's Mind, Body and Bond questions.",
      actionLabel: 'Check in now',
    };
    if (todayFocus === 'mind') return {
      title: 'Take a five-minute reset',
      description: 'Start with one minute of 4-4-4 breathing, then continue into the guided reset.',
      actionLabel: 'Start five-minute reset',
    };
    if (todayFocus === 'body') return {
      title: weeklyWorkout?.title ?? 'Move your body',
      description: weeklyWorkout
        ? `${weeklyWorkout.exercises.length} ${weeklyWorkout.exercises.length === 1 ? 'move' : 'moves'} · ${weeklyWorkout.duration_mins} min`
        : assignmentKnown && !workoutError
          ? 'No workout has been assigned this week yet. Check Body for updates.'
          : 'Explore workouts in Body.',
      actionLabel: weeklyWorkout ? 'Start workout' : 'View Body',
    };
    if (todayFocus === 'bond') return {
      title: 'Make time to connect',
      description: 'Choose one intentional moment with your family today.',
      actionLabel: 'Open Present Dad Mode',
    };
    return null;
  }, [assignmentKnown, isOffline, todayFocus, weeklyWorkout, workoutError]);

  const officialDadDateSuggestion = data?.dadDates?.find(
    (activity) => activity.source === 'admin' && activity.user_id === null,
  );
  const officialDadDateTime = officialDadDateSuggestion?.time_of_day?.trim();
  const officialDadDateTimeLabel = officialDadDateTime && !/^any\s+time$/i.test(officialDadDateTime)
    ? officialDadDateTime
    : null;

  const supportingTools = useMemo<SupportingTool[]>(() => [
    {
      key: 'meal',
      icon: 'coffee',
      title: weeklyRecipe?.title ?? 'Cook Together',
      detail: weeklyRecipe
        ? `${weeklyRecipe.prep_mins} min · Cook with your kids this week.`
        : recipeAssignmentKnown && !weeklyRecipeError && !recipeLoading
          ? 'No recipe is scheduled for this week.'
          : 'Explore recipes to cook together with your kids.',
      onPress: () => navigation.navigate('CookTogether', {
        weeklyOnly: true,
        recipeId: weeklyRecipe?.id,
        unavailableMessage: recipeLoading
          ? "This week's recipe is still loading. Please try again shortly."
          : weeklyRecipeError ?? "No recipe is scheduled for this week.",
      }),
    },
    {
      key: 'bond',
      icon: 'heart',
      title: officialDadDateSuggestion?.name ?? 'Bond suggestion',
      detail: officialDadDateTimeLabel ?? 'Find one simple way to connect today.',
      onPress: () => navigation.navigate('Tabs', { screen: 'Bond' }),
    },
  ], [assignmentKnown, isOffline, navigation, officialDadDateSuggestion?.name, officialDadDateTimeLabel, recipeAssignmentKnown, recipeLoading, weeklyRecipe, weeklyRecipeError, weeklyWorkout, workoutError, workoutLoading]);

  const handleRefresh = useCallback(async () => {
    if (refreshInFlight.current) return;
    refreshInFlight.current = true;
    // A refresh makes the previous failure notice stale.
    dismissToast();
    setRefreshing(true);
    try {
      // Section reads update their own state; a slow section must not keep
      // Today's refresh gesture locked after the dashboard has settled.
      void Promise.allSettled([
        refreshWeeklyWorkout(),
        refreshCookTogether(),
        latestReport.refresh(),
        liveStreak.refresh(),
        dailyHealth.syncAndRefresh(),
      ]);
      await refresh();
    } finally {
      refreshInFlight.current = false;
      setRefreshing(false);
    }
  }, [dismissToast, refresh, refreshCookTogether, refreshWeeklyWorkout, latestReport.refresh, liveStreak.refresh, dailyHealth.syncAndRefresh]);

  const openPillar = useCallback((pillar: 'mind' | 'body' | 'bond') => {
    navigation.navigate('Tabs', { screen: pillar === 'mind' ? 'Mind' : pillar === 'body' ? 'Fit' : 'Bond' });
  }, [navigation]);

  if (showHomeSkeleton) {
    return (
      <SafeAreaView key="home-skeleton" edges={['top']} style={{ flex: 1, backgroundColor: colors.dark }}>
        <View className="px-[20px] pt-md">
          <AppTopBar showNotifications
            showNavigation
            variant="rings"
            accountInitial={accountInitial}
            activeSection={activeSection}
            onSelectSection={onSelectSection}
          />
        </View>
        <HomeSkeleton />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      key="home-content"
      edges={['top']}
      style={{ flex: 1, backgroundColor: colors.dark }}
    >
      {crisisOpen ? <CrisisSupportSheet onClose={() => setCrisisOpen(false)} /> : null}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="px-[20px] pt-md gap-[16px]"
          contentContainerStyle={{ paddingBottom: bottomClearance }}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => void handleRefresh()} tintColor={colors.lime} />
          }
        >
          <AppTopBar showNotifications
            showNavigation
            variant="rings"
            accountInitial={accountInitial}
            activeSection={activeSection}
            onSelectSection={onSelectSection}
          />
          <GlobalErrorToastReporter message={dashboardError && !data && !isOffline ? "We couldn't bring in today's check-in, score and plan. Try again in a moment." : null} />
          <GlobalErrorToastReporter message={syncError ?? dailyHealth.syncError} />

          {!data ? (
            <TodayScoreRings
              score={null}
              items={[{ label: 'Mind', value: null }, { label: 'Body', value: null }, { label: 'Bond', value: null }]}
              missingScore="—"
            />
          ) : null}

          {data ? (
            <>
              <FadeInView>
                <GreetingHeader
                  name={displayName}
                />
              </FadeInView>
              {!isOffline ? <BadgeCelebration userId={user.id} badges={data.badgesReadFailed ? null : data.badges} /> : null}

              <FadeInView delay={90}>
                <TodayScoreRings
                  score={score}
                  missingScore="—"
                  scoreUnavailable={Boolean(data.scoreError)}
                  baselineBuilding={!data.scoreError && !data.baselineAvailable}
                  items={scoreItems}
                  scoreModelVersion={data.scoreModelVersion}
                  proTease="Your insights"
                  proTeaseLocked={scoreInsightsAccess === false}
                  userId={user.id}
                  onInsightsPress={openScoreInsights}
                  onPillarPress={openPillar}
                  accessibilityLabel="Open Dad Health Score details"
                />
              </FadeInView>

              <HealthSnapshotCard
                rows={dailyHealth.rows}
                todayDate={todayDate}
                error={dailyHealth.error}
                onSeeAll={() => navigation.navigate('DailyHealthData')}
              />

              {focusContent && todayFocus ? (
                <TodayFocusCard {...focusContent} pillar={FOCUS_PILLAR_LABEL[todayFocus]} onPress={openFocus} />
              ) : null}

              {checkedInToday ? (
                <CheckInFollowUp
                  moodValue={checkedInMood}
                  stressLevel={checkedInStress}
                  energyLevel={checkedInEnergy}
                  connectionLevel={checkedInConnection}
                  planAccess={buildMyPlanAccess}
                  userId={user.id}
                  onAction={openCheckInAction}
                  onPlan={openCheckInPlan}
                />
              ) : null}

              <StreakCard
                status={liveStreak.data}
                error={liveStreak.error}
                onRetry={() => void liveStreak.refresh()}
                freezeAccess={streakFreezeAccess}
                userId={user.id}
                onUpgrade={() => openPro('streak_freeze', 'Freeze your streak once a week', 'lock')}
              />

              <TodayWorkoutCard
                title={weeklyWorkout?.title ?? 'Your weekly workout'}
                detail={
                  weeklyWorkout
                    ? `${weeklyWorkout.duration_mins} min · ${weeklyWorkout.exercises.length} ${
                        weeklyWorkout.exercises.length === 1 ? 'move' : 'moves'
                      }`
                    // Only claim no assignment when the result is known.
                    : assignmentKnown && !workoutError
                      ? 'No workout scheduled this week. Explore the workout library to find something that works for you.'
                      : 'Explore the workout library to find something that works for you.'
                }
                hasWorkout={Boolean(weeklyWorkout?.id)}
                onPress={() =>
                  weeklyWorkout?.id
                    ? navigation.navigate('ActiveWorkout', {
                        workoutId: weeklyWorkout.id,
                      })
                    : navigation.navigate('Tabs', {
                        screen: 'Fit',
                        params: { openWorkoutLibrary: true },
                      })
                }
              />

              <Surface className="pb-[8px]">
                <SectionLabel>This week</SectionLabel>
                <WeeklyReportCard
                  report={latestReport.report}
                  onOpen={() => {
                    if (manualModalBlocked) return;
                    setReportWeek(undefined);
                    setReportOpen(true);
                    if (!latestReport.loading) void latestReport.refresh();
                  }}
                />
                <ChallengeCard
                  challenge={data.challenge}
                  onOpenChallenge={data.challenge
                    ? () => navigation.navigate('WeeklyChallenge', { challengeId: data.challenge!.id })
                    : undefined}
                />
                <SupportingTools tools={supportingTools} />
              </Surface>

              {reminders.length > 0 ? (
                <RemindersList reminders={reminders} />
              ) : null}

              <ScoreDetailSheet
                visible={scoreVisible}
                onClose={closeScoreSheet}
                score={score}
                scoreUnavailable={Boolean(data.scoreError)}
                baselineBuilding={!data.scoreError && !data.baselineAvailable}
                items={scoreDetailItems}
                scoreModelVersion={data.scoreModelVersion}
                isPro={scoreInsightsAccess === true}
                entitlementKnown={scoreInsightsAccess !== null}
                userId={user.id}
                onUpgrade={requestScoreUpgrade}
                onDismiss={finishScoreDismissal}
              />
            </>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
      <WeeklyReportSheet
        key={`weekly-report:${user.id}`}
        accountName={displayName === 'Dad' ? undefined : displayName}
        visible={reportVisible}
        report={shownReport.report}
        loading={shownReport.loading || (weeklyReportAccess === null && loading)}
        error={shownReport.error}
        empty={shownReport.empty}
        emptyReason={shownReport.emptyReason}
        userId={user.id}
        onShow={() => setReportDidShow(true)}
        onClose={() => setReportOpen(false)} onRetry={() => {
          if (weeklyReportAccess === null) void refresh(); else void shownReport.refresh();
        }}
        onUpgrade={() => { if (reportUpgradePending.current) return; reportUpgradePending.current = user.id; setReportOpen(false); }}
        onFocus={pillar => {
          if (!reportOpen || reportUpgradePending.current || !shownReport.report
            || reportFocus(shownReport.report)?.pillar !== pillar) return;
          if (reportFocusGate.current.queue(user.id, pillar)) setReportOpen(false);
        }}
        onDismiss={() => {
          if (!reportMounted.current) return;
          setReportNativePresented(false);
          setReportDidShow(false);
          const owner = reportUpgradePending.current; reportUpgradePending.current = null;
          if (reportMounted.current && owner === user.id) openPro('weeklyReport', 'Your weekly report', 'lock', 'weekly_report');
          const focus = reportFocusGate.current.take(user.id);
          if (owner || !focus) return;
          if (focus === 'mind') navigation.navigate('BreathingSession');
          else if (focus === 'body') navigation.navigate('Tabs', { screen: 'Fit', params: { openWorkoutLibrary: true } });
          else navigation.navigate('Tabs', { screen: 'Bond', params: { openPresentDad: String(Date.now()) } });
        }} />
      <PushPrePermissionPrompt
        eligible={permissionPresented || (permissionEligible && !manualModalBlocked
          && !waitForPromptDecision && !startCheckInAfterTour.current && checkedInToday !== null && !loading)}
        onAlreadyHandled={setPermissionHandledFor}
        onPresentationChange={setPermissionPresented}
      />
      <FirstRunTour
        key={`first-run-tour:${user.id}`}
        visible={tourVisible && !biometricPresented}
        onShow={() => { if (Platform.OS === 'ios') setTourNativePresented(true); }}
        onDismiss={() => setTourNativePresented(false)}
        onFinish={(startCheckIn) => {
          finishFirstRunTour(user.id);
          startCheckInAfterTour.current = startCheckIn;
          setTourVisible(false);
        }}
      />
      <DailyCheckInModal
        key={`daily-check-in:${user.id}`}
        visible={checkInVisible}
        reminderMessage={reminderMessage}
        initialAnswers={initialCheckInAnswers}
        saving={checkingIn}
        onShow={confirmCheckInShown}
        onClose={() => { pendingPrompt.current = null; setCheckInModalOpen(false); }}
        onDismiss={() => { if (reportMounted.current && !checkInModalOpen) setCheckInNativePresented(false); }}
        onSave={handleCheckIn}
      />
    </SafeAreaView>
  );
}
