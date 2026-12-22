import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import recommendationModule from '../lib/checkInRecommendation.js';

const { checkInRecommendation } = recommendationModule;

const root = new URL('../', import.meta.url);

async function source(path) {
  return readFile(new URL(path, root), 'utf8');
}

test('Today follows the approved score-led hierarchy', async () => {
  const screen = await source('screens/DashboardScreen.tsx');
  const signedInStart = screen.indexOf('          {data ? (');
  assert.ok(signedInStart >= 0);
  const signedIn = screen.slice(signedInStart);
  // Rings stage 1 (mockup 01): greeting, rings, health snapshot, then the one focus;
  // the remaining features follow, with report, challenge and tools grouped under "This week".
  const ordered = [
    '<GreetingHeader',
    '<TodayScoreRings',
    '<HealthSnapshotCard',
    '<TodayFocusCard',
    '<CheckInFollowUp',
    '<StreakCard',
    '<TodayWorkoutCard',
    '<SectionLabel>This week</SectionLabel>',
    '<WeeklyReportCard',
    '<ChallengeCard',
    '<SupportingTools',
    '<RemindersList',
  ].map((needle) => signedIn.indexOf(needle));

  ordered.forEach((index) => assert.ok(index >= 0));
  for (let index = 1; index < ordered.length; index += 1) {
    assert.ok(ordered[index] > ordered[index - 1], 'Today hierarchy is out of order');
  }
  assert.equal(screen.includes('<TodaysPlan'), false);
  assert.equal(signedIn.includes('<MoodWeekCard'), false);
  assert.match(screen, /reminders\.length > 0 \?/);
  assert.ok(screen.includes('<ScoreDetailSheet'));
});

test('daily check-in uses approved Mind, Body, Bond wording with optional Sleep', async () => {
  const [modal, moods, dashboard, screen, prompt] = await Promise.all([
    source('components/dashboard/DailyCheckInModal.tsx'),
    source('components/mockup/MoodCheckInRow.tsx'),
    source('hooks/useDashboard.ts'),
    source('screens/DashboardScreen.tsx'),
    source('lib/dailyCheckInPrompt.js'),
  ]);

  const moodLabels = [...moods.matchAll(/label: '([^']+)'/g)].map((match) => match[1]);
  assert.deepEqual(moodLabels, ['Struggling', 'Low', 'Okay', 'Good', 'Great']);
  const moodValues = [...moods.matchAll(/label: '[^']+', value: (\d)/g)].map((match) => Number(match[1]));
  assert.deepEqual(moodValues, [1, 2, 3, 4, 5]);
  for (const label of ['Exhausted', 'Tired', 'Okay', 'Good', 'Energised', 'Disconnected', 'Distant', 'Neutral', 'Connected', 'Very connected']) {
    assert.ok(modal.includes(`'${label}'`), `Missing check-in option: ${label}`);
  }
  assert.ok(modal.includes("How's your head today?"));
  assert.ok(modal.includes('How are you feeling physically?'));
  assert.ok(modal.includes('How connected do you feel today?'));
  assert.equal(modal.includes('Overwhelmed'), false);
  assert.equal(modal.includes('How stressed do you feel today?'), false);
  assert.ok(modal.includes('>Sleep</Text>'));
  assert.ok(modal.includes('Add sleep hours (optional)'));
  assert.ok(modal.includes('accessibilityLabel={label}'));
  assert.ok(modal.includes('accessibilityState={{ checked: selected }}'));
  assert.ok(modal.includes('{option.emoji}'));
  assert.ok(modal.includes('setMoodValue(option.value)'));
  assert.ok(modal.includes('setEnergyLevel(index + 1)'));
  assert.ok(modal.includes('setConnectionLevel(index + 1)'));
  assert.equal(screen.includes('<CheckInPanel'), false);
  assert.ok(screen.includes('<DailyCheckInModal'));
  assert.ok(screen.includes('reminderMessage={reminderMessage}'));
  assert.ok(screen.includes('waitForPromptDecision'));
  // f734767: the prompt state is persisted once the modal has actually been shown (counted once).
  assert.ok(screen.includes('void AsyncStorage.setItem(dailyCheckInStorageKey, JSON.stringify(pending.state))'));
  assert.ok(screen.includes('pendingPrompt.current = null; // Repeated native onShow must count only once.'));
  assert.ok(screen.includes("state === 'active' && previousState !== 'active'"));
  assert.ok(screen.includes('setForegroundSessionId((sessionId) => sessionId + 1)'));
  assert.ok(screen.includes('attemptedCheckInPromptSessions.has(promptDecisionKey)'));
  assert.ok(screen.includes('attemptedCheckInPromptSessions.add(promptDecisionKey)'));
  assert.ok(screen.includes('const dailyCheckInStorageKey = `dadhealth.daily-check-in-prompt.v2.${user.id}`'));
  assert.ok(prompt.includes('MAX_DAILY_CHECK_IN_PROMPTS = 3'));
  assert.ok(prompt.includes('A moment for you. How are you feeling today?'));
  assert.ok(prompt.includes('You skipped your check-in earlier. Got a minute for yourself?'));
  assert.ok(prompt.includes("Still haven't checked in today? Take a moment when you're ready."));
  assert.ok(screen.includes('if (checkInModalOpen)'));
  // f734767 widened the guard so the prompt never stacks on the report, score sheet or biometric prompt.
  assert.ok(screen.includes('if (reportOpen || reportNativePresented || checkInNativePresented || openWeeklyReport || scoreSheetOpen || scoreNativePresented || pendingBiometricEnrollment || openScoreDetail || permissionPresented || requestedCheckIn) {'));
  assert.ok(modal.includes('Skip for now'));
  assert.ok(modal.includes('{reminderMessage ??'));
  assert.ok(modal.includes("onRequestClose={close}"));
  assert.ok(modal.includes('transparent'));
  assert.ok(modal.includes('bg-black/70'));
  assert.ok(modal.includes('const modalHeight = height * 0.85'));
  assert.ok(modal.includes("maxHeight: '100%', height: modalHeight, flexShrink: 1"));
  assert.ok(modal.includes('FormKeyboardAvoidingView as KeyboardAvoidingView'));
  assert.equal(modal.includes('contentContainerStyle={{ flexGrow: 1 }}'), false);
  assert.ok(modal.includes('<ScrollView'));
  assert.ok(modal.includes('inputAccessoryViewID={Platform.OS === \'ios\' ? SLEEP_INPUT_ACCESSORY_ID : undefined}'));
  assert.ok(modal.includes('<InputAccessoryView nativeID={SLEEP_INPUT_ACCESSORY_ID}>'));
  assert.ok(modal.includes('onSubmitEditing={() => Keyboard.dismiss()}'));
  const scrollEnd = modal.indexOf('</ScrollView>');
  const next = modal.indexOf('label="Continue"');
  const skip = modal.indexOf('accessibilityLabel="Skip for now"');
  assert.ok(scrollEnd >= 0 && next >= 0 && skip >= 0);
  assert.ok(next < scrollEnd);
  assert.equal(modal.includes('automaticallyAdjustKeyboardInsets'), false);
  assert.equal(modal.includes('presentationStyle="fullScreen"'), false);
  assert.equal(modal.includes('>Dad Health</Text>'), false);
  assert.ok(skip < scrollEnd);
  assert.equal(modal.includes('<Feather name="x"'), false);
  assert.ok(modal.includes("setStage(stage === 'mind' ? 'body' : 'bond')"));
  assert.ok(modal.includes("setStage('mind')"));
  const publicHome = await source('screens/HomeScreen.tsx');
  assert.match(publicHome, /<GuestSupport/);
  assert.doesNotMatch(publicHome, /Very low|lowestLabel/);
  assert.ok(dashboard.includes('payload: { date, moodValue, energyLevel, connectionLevel, sleepHours }'));
  assert.ok(dashboard.includes('stress_level: log.stress_level ?? null'));
  assert.ok(dashboard.includes('const saveCheckIn = useCallback(async ('));
  assert.ok(screen.includes('saveCheckIn(moodValue, energyLevel, connectionLevel, sleepHours)'));
  assert.ok(modal.includes('Check-in saved for Mind, Body and Bond.'));
});

test('online and offline check-in saves preserve omitted fields and replay old queue payloads', async () => {
  const [dashboard, storage, sync, recommendation] = await Promise.all([
    source('hooks/useDashboard.ts'),
    source('lib/offlineStorage.ts'),
    source('lib/offlineSync.ts'),
    source('lib/checkInRecommendation.js'),
  ]);

  assert.ok(dashboard.includes('payload: { date, moodValue, energyLevel, connectionLevel, sleepHours }'));
  assert.ok(storage.includes('stressLevel?: number'));
  assert.ok(storage.includes('energyLevel?: number'));
  assert.ok(storage.includes('connectionLevel?: number'));
  assert.ok(storage.includes('sleepHours?: number | null'));
  assert.ok(sync.includes(".update(moodPayload)"));
  assert.ok(sync.includes(".insert({ user_id: item.userId, date, ...moodPayload })"));
  assert.ok(sync.includes("if (inserted.error.code !== '23505') throw inserted.error"));
  assert.ok(sync.includes('if (existingMood.data)'));
  assert.ok(sync.includes('if (sleepHours != null) {'));
  assert.ok(sync.includes('await saveManualSleep(item.userId, date, sleepHours, item.createdAt)'));
  assert.ok(sync.includes('stressLevel == null ? {} : { stress_level: stressLevel }'));
  assert.ok(sync.includes('energyLevel == null ? {} : { energy_level: energyLevel }'));
  assert.ok(sync.includes('connectionLevel == null ? {} : { connection_level: connectionLevel }'));
  assert.ok(sync.includes('PartialDailyCheckInSaveError'));
  assert.equal(sync.includes(".upsert(moodPayload"), false);
  assert.ok(dashboard.includes('stress_level: previousTodayMood?.stress_level ?? null'));
  assert.ok(dashboard.includes('energy_level: energyLevel'));
  assert.ok(dashboard.includes('connection_level: connectionLevel'));
  assert.ok(dashboard.includes('const todayKey = () => toLocalDateKey(new Date())'));
  assert.ok(dashboard.includes('if (checkInLock.current) return { error: null, inFlight: true }'));
  assert.ok(dashboard.includes('refreshDashboardForUser(userId)'));
  assert.equal(dashboard.includes('[check-in-timing]'), false);
  assert.match(recommendation, /stressLevel !== null && stressLevel >= 4/);
  assert.match(recommendation, /if \(moodValue <= 2\)/);
  assert.match(recommendation, /if \(moodValue === 1\)/);
  assert.match(recommendation, /if \(energyLevel === 1\)/);
  assert.match(recommendation, /if \(connectionLevel === 1\)/);
  assert.match(recommendation, /label: 'Find a free workout', action: 'body'/);
  assert.doesNotMatch(recommendation, /action: 'support'/);
  assert.match(recommendation, /stressLevel !== null && stressLevel === 3/);
});

test('Mind urgent-help flow preserves details-first, explicit call confirmation', async () => {
  const [crisis, mind, dashboard] = await Promise.all([
    source('lib/crisisSupport.ts'),
    source('screens/MindScreen.tsx'),
    source('screens/DashboardScreen.tsx'),
  ]);
  assert.match(crisis, /await Linking.openURL\(crisisActionUrl\(action\)\)/);
  assert.ok(mind.includes('crisisOpen ? <CrisisSupportSheet'));
  assert.ok(dashboard.includes('crisisOpen ? <CrisisSupportSheet'));
  assert.ok(mind.includes('onPress={showCrisisSupportDetails}'));
  assert.ok(dashboard.includes("else if (action === 'support') showCrisisSupportDetails()"));
  assert.ok(dashboard.includes("navigation.navigate('Tabs', { screen: 'Fit' })"));
});

test('Phase 2B migration is additive, nullable, constrained, and leaves RLS/history intact', async () => {
  const migration = await source('../dadHealth/supabase/migrations/20261012120000_daily_checkin_energy_connection.sql');
  const schema = await source('../dadHealth/supabase/schema.sql');
  const scoreMigration = await source('../dadHealth/supabase/migrations/20260925120000_score_detail_canonical_fields.sql');
  const manualScoreMigration = await source('../dadHealth/supabase/migrations/20260928140000_manual_activity_logging.sql');

  assert.match(migration, /add column if not exists energy_level smallint/);
  assert.match(migration, /add column if not exists connection_level smallint/);
  assert.match(migration, /check \(energy_level between 1 and 5\)/);
  assert.match(migration, /check \(connection_level between 1 and 5\)/);
  assert.match(migration, /Null for historical or older-client records/);
  assert.match(migration, /before update on public\.mood_logs[\s\S]*preserve_mood_checkin_optional_values/);
  for (const field of ['stress_level', 'energy_level', 'connection_level']) {
    assert.match(migration, new RegExp(`new\\.${field} is null then new\\.${field} := old\\.${field}`));
  }
  assert.equal(/\b(update|delete|truncate)\s+(public\.)?mood_logs\b/i.test(migration), false);
  assert.equal(/create\s+policy|drop\s+policy|disable\s+row\s+level\s+security/i.test(migration), false);
  assert.match(schema, /energy_level smallint,/);
  assert.match(schema, /connection_level smallint,/);
  assert.match(scoreMigration, /when m\.stress_level is null then/);
  assert.match(scoreMigration, /mood_value - case when m\.mood_scale_version = 1 then 1 else 0 end/);
  assert.match(manualScoreMigration, /from public\.sleep_logs s/);
  assert.match(manualScoreMigration, /from public\.workout_sessions w/);
  assert.match(manualScoreMigration, /from public\.bond_logs bl/);
  assert.doesNotMatch(manualScoreMigration, /energy_level|connection_level/);
  assert.doesNotMatch(migration, /calculate_dad_score_period|sleep_logs|workout_sessions|bond_logs/);
});

test('lowest-pillar focus uses approved tie order and existing destinations', async () => {
  const [helper, screen] = await Promise.all([
    source('lib/todayFocus.ts'),
    source('screens/DashboardScreen.tsx'),
  ]);

  assert.ok(helper.includes("if (!checkedInToday) return 'checkin'"));
  assert.ok(helper.includes("const PILLAR_ORDER = ['mind', 'body', 'bond']"));
  assert.ok(screen.includes("navigation.navigate('BreathingSession')"));
  assert.ok(screen.includes("navigation.navigate('ActiveWorkout'"));
  assert.ok(screen.includes("navigation.navigate('Tabs', { screen: 'Bond' })"));
  assert.ok(screen.includes("actionLabel: 'Start five-minute reset'"));
  assert.ok(screen.includes("title: 'Take a five-minute reset'"));
  assert.ok(screen.includes("actionLabel: weeklyWorkout ? 'Start workout' : 'View Body'"));
  assert.ok(screen.includes("actionLabel: 'Open Present Dad Mode'"));
});

test('Today score card and detail sheet use canonical values for Free and Pro', async () => {
  const [screen, scoreCard, hook, moments] = await Promise.all([
    source('screens/DashboardScreen.tsx'),
    source('components/dashboard/TodayScoreRings.tsx'),
    source('hooks/useDashboard.ts'),
    source('lib/proMoments.ts'),
  ]);

  assert.ok(hook.includes('mind_week_change,body_week_change,bond_week_change'));
  assert.ok(screen.includes("highlighted: weakest === 'mind'"));
  assert.ok(screen.includes("highlighted: weakest === 'body'"));
  assert.ok(screen.includes("highlighted: weakest === 'bond'"));
  assert.ok(screen.includes('const trends = [data?.mindWeekChange, data?.bodyWeekChange, data?.bondWeekChange]'));
  assert.ok(scoreCard.includes('formatScoreTrend(item.trend)'));
  assert.ok(screen.includes('trend: trends[0] ?? null'));
  assert.ok(screen.includes('trend: trends[1] ?? null'));
  assert.ok(screen.includes('trend: trends[2] ?? null'));
  assert.ok(screen.includes('const scoreDetailItems = scoreItems'));
  assert.equal(screen.includes('selectTodayFocus'), false);
  assert.ok(hook.includes('total_score,weakest_pillar,recommended_action'));
  assert.ok(scoreCard.includes('trend.arrow'));
  assert.ok(screen.includes('proTease="Your insights"'));
  assert.ok(screen.includes('accessibilityLabel="Open Dad Health Score details"'));
  assert.equal(screen.includes('lockedValues={!data.isPro}'), false);
  const detail = await source('components/dashboard/ScoreDetailSheet.tsx');
  assert.ok(detail.includes('Score trends'));
  assert.ok(detail.includes('Share report'));
  assert.ok(detail.includes('useProgressReport(sheetUserId, isPro)'));
  // Preserve the user's device-refined height and fixed header spacing.
  assert.ok(detail.includes('height: "80%", maxHeight: "80%", flexShrink: 0'));
  assert.ok(detail.includes('flexShrink: 0, paddingTop: 32'));
  assert.ok(detail.includes('className="rounded-t-[28px] border-t border-track bg-dark"'));
  assert.ok(detail.includes('<SheetHeader title="Score details" subtitle="Your health, in context." onClose={onClose} />'));
  assert.ok(detail.includes('{!isPro && entitlementKnown ? <Surface variant="focus" className="gap-sm">'));
  assert.ok(moments.includes('Understand your score'));
  assert.ok(moments.includes('personalised insights, weekly trends and recommendations.'));
  assert.ok(moments.includes("cta: 'Unlock my insights'"));
});

test('post-check-in supports pillar-specific actions and preserves the Pro CTA', async () => {
  const [screen, followUp, focusCard] = await Promise.all([
    source('screens/DashboardScreen.tsx'),
    source('components/dashboard/CheckInFollowUp.tsx'),
    source('components/dashboard/TodayFocusCard.tsx'),
  ]);

  assert.ok(screen.includes('planAccess={buildMyPlanAccess}'));
  assert.ok(followUp.includes("planAccess === false ? 'Build my plan with Dad Health Pro' : 'Build my plan'"));
  assert.match(followUp, /planAccess === false \? <ProBadge \/> : null/);
  assert.ok(followUp.includes('advice.primary.state'));
  assert.ok(!followUp.includes('secondaryActions'));
  // Rings stage 1: the focus card owns Today's single lime primary; the follow-up action is secondary.
  assert.match(followUp, /<PillButton\s+variant="secondary"\s+label=\{advice\.primary\.action\.label\}\s+onPress=\{\(\) => onAction\(advice\.primary\.action\.action\)\}/);
  assert.match(focusCard, /<PillButton label=\{actionLabel\} onPress=\{onPress\} \/>/);
  assert.doesNotMatch(focusCard, /variant="secondary"/);
  assert.match(followUp, /<ListRow[\s\S]*?title="Build my plan"[\s\S]*?onPress=\{onPlan\}/);
  assert.ok(followUp.includes('<ProBadge />'));
  assert.match(screen, /requestMoment\(\{[\s\S]*?id: 'checkIn'/);
});

test('one lowest answer shows one primary recommendation only', () => {
  const result = checkInRecommendation(1, null, 4, 4);
  assert.equal(result.primary.action.action, 'breathing');
  assert.equal('secondaryActions' in result, false);
});

test('two lowest answers prioritize Mind without adding another action row', () => {
  const result = checkInRecommendation(1, null, 4, 1);
  assert.equal(result.primary.action.action, 'breathing');
  assert.equal('secondaryActions' in result, false);
});

test('three lowest answers show only the Mind primary action', () => {
  const result = checkInRecommendation(1, null, 1, 1);
  assert.equal(result.primary.state, 'You deserve support today.');
  assert.equal(result.primary.action.action, 'breathing');
  assert.equal('secondaryActions' in result, false);
});

test('Body and Bond can each lead when Mind is not the lowest answer', () => {
  const body = checkInRecommendation(4, null, 1, 4);
  const bond = checkInRecommendation(4, null, 4, 1);
  assert.equal(body.primary.action.action, 'body');
  assert.equal(bond.primary.action.action, 'bond');
});

test('Today uses the assigned Cook Together recipe for Free and Pro users', async () => {
  const [screen, fitnessHook, cookHook] = await Promise.all([
    source('screens/DashboardScreen.tsx'),
    source('hooks/useFitnessLibrary.ts'),
    source('hooks/useCookTogetherRecipes.ts'),
  ]);

  assert.ok(fitnessHook.includes(".from('workouts')"));
  assert.ok(fitnessHook.includes(".eq('source', 'admin')"));
  // a0ab9f4 moved the workout entry out of the supporting list into its own Today card.
  assert.ok(screen.includes('<TodayWorkoutCard'));
  assert.ok(screen.includes("key: 'meal'"));
  assert.ok(screen.includes("key: 'bond'"));
  assert.ok(screen.includes('title: weeklyRecipe?.title ?? \'Cook Together\''));
  assert.ok(screen.includes('refreshCookTogether()'));
  assert.match(screen, /navigation\.navigate\('CookTogether', \{\s*weeklyOnly: true,\s*recipeId: weeklyRecipe\?\.id,\s*unavailableMessage: recipeLoading/);
  assert.ok(screen.includes('weeklyRecipeError ?? "No recipe is scheduled for this week."'));
  assert.ok(cookHook.includes(".from('free_weekly_recipe_assignments').select('week_start,recipe_id').maybeSingle()"));
  assert.ok(cookHook.includes('await fetchWeeklyRecipe(assignedId)'));
  assert.ok(screen.includes('useCookTogetherRecipes(user.id, true)'));
  assert.ok(cookHook.includes(".eq('id', recipeId)"));
  assert.ok(cookHook.includes('if (!recipeResult.error) {'));
  assert.ok(cookHook.includes('if (!savedResult.error) {'));
  assert.doesNotMatch(cookHook, /isPro|useEntitlement/);
});

test('completed check-in confirms all three pillars without showing stale scores', async () => {
  const [screen, modal] = await Promise.all([
    source('screens/DashboardScreen.tsx'),
    source('components/dashboard/DailyCheckInModal.tsx'),
  ]);

  assert.ok(modal.includes('Check-in complete'));
  assert.ok(modal.includes('await onSave({ moodValue, energyLevel, connectionLevel, sleepHours })'));
  assert.ok(modal.includes('Saved on this device. It will sync when you\'re back online.'));
  assert.ok(modal.includes('<AnswerSummary icon="wind" label="Mind"'));
  assert.ok(modal.includes('<AnswerSummary icon="activity" label="Body"'));
  assert.ok(modal.includes('<AnswerSummary icon="heart" label="Bond"'));
  assert.equal(screen.includes('Your Mind, Body and Bond scores will refresh shortly.'), false);
  assert.equal(screen.includes('Your Mind score is now'), false);
  assert.ok(screen.includes('saveCheckIn(moodValue, energyLevel, connectionLevel, sleepHours)'));
  assert.ok(screen.includes('refreshDashboardForUser'));
  assert.equal(screen.includes('<CheckInPanel'), false);
});

test('Today uses Rings surfaces and warns only for real critical pillar scores', async () => {
  const [screen, score, focus, streak, challenge, theme] = await Promise.all([
    source('screens/DashboardScreen.tsx'),
    source('components/dashboard/TodayScoreRings.tsx'),
    source('components/dashboard/TodayFocusCard.tsx'),
    source('components/dashboard/StreakCard.tsx'),
    source('components/dashboard/ChallengeCard.tsx'),
    source('theme.ts'),
  ]);

  assert.ok(screen.includes('[breakdown.mind, breakdown.body, breakdown.bond]'));
  assert.ok(screen.includes('.every((value) => value === 5 || value === 10)'));
  assert.ok(screen.includes("warning: allPillarsCritical && weakest === 'mind'"));
  assert.ok(screen.includes("warning: allPillarsCritical && weakest === 'body'"));
  assert.ok(screen.includes("warning: allPillarsCritical && weakest === 'bond'"));
  assert.ok(theme.includes("warningTint: 'rgba(184, 74, 66, 0.2)'"));
  assert.ok(score.includes('const showWarning = !baselineBuilding && !scoreUnavailable && item.warning'));
  assert.match(score, /backgroundColor: showWarning\s*\? colors.warningTint\s*: highlight === pillar \|\| isWeakest\s*\? colors.oliveTint\s*: colors.surface/);
  assert.ok(score.includes('const isWeakest = !scoreUnavailable && item.value !== null && item.highlighted'));
  assert.equal(focus.includes("import Card from '../Card'"), false);
  assert.equal(streak.includes("import Card from '../Card'"), false);
  assert.equal(challenge.includes("import Card from '../Card'"), false);
  // Rings stage 1 replaces the divider-led sections with the mockups' flat Rings surfaces.
  assert.ok(focus.includes('<Surface variant="focus"'));
  assert.ok(streak.includes('<Surface className="gap-md">'));
  const week = screen.indexOf('<SectionLabel>This week</SectionLabel>'), challengeCard = screen.indexOf('<ChallengeCard');
  assert.ok(week >= 0 && challengeCard >= 0);
  assert.ok(week < challengeCard);
  assert.ok(screen.includes("title: 'Make time to connect'"));
});
