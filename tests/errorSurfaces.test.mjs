import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

async function source(path) {
  return readFile(new URL(path, root), 'utf8');
}

test('persistent offline state uses the root connectivity toast without changing screen safe areas', async () => {
  const [app, banner, network, toast, topBar] = await Promise.all([
    source('App.js'),
    source('components/OfflineStatusBanner.tsx'),
    source('contexts/NetworkContext.tsx'),
    source('components/GlobalConnectivityToast.tsx'),
    source('components/AppTopBar.tsx'),
  ]);

  assert.ok(app.includes('<OfflineStatusBanner>'));
  assert.equal(banner.includes('SafeAreaInsetsContext.Provider'), false);
  assert.equal(banner.includes('const { banner }'), false);
  assert.ok(banner.includes("style={{ flex: 1, backgroundColor: 'transparent' }}"));
  assert.equal(network.includes('StatusBanner'), false);
  assert.ok(toast.includes('toast && toast.tone !== \'online\''));
  assert.ok(toast.includes('toast?.message ?? null'));
  assert.ok(toast.includes("You're offline."));
  assert.ok(toast.includes('top: insets.top + 8'));
  assert.ok((await source('contexts/RootNavigator.tsx')).includes('<GlobalConnectivityToast />'));
  assert.ok(! (await source('navigation/BottomTabNavigator.tsx')).includes('<GlobalConnectivityToast'));
  assert.ok((await source('navigation/tabBarLayout.ts')).includes('Math.max(measuredHeight ?? 0, minimumHeight)'));
  assert.equal(network.includes('showOfflineNotice'), false);
  assert.equal(topBar.includes('banner'), false);
});

test('connectivity transitions and attempted offline actions use the auto-dismissing root notice', async () => {
  const [toast, network] = await Promise.all([
    source('components/GlobalConnectivityToast.tsx'),
    source('contexts/NetworkContext.tsx'),
  ]);

  assert.equal(toast.includes('BOTTOM_NAV_CLEARANCE'), false);
  assert.ok(toast.includes('pointerEvents="none"'));
  assert.ok(toast.includes('accessibilityRole="alert"'));
  assert.ok(toast.includes("position: 'absolute'"));
  assert.ok((await source('navigation/tabBarLayout.ts')).includes('Math.max(measuredHeight ?? 0, minimumHeight)'));
  assert.ok(toast.includes('top: insets.top + 8'));
  assert.ok(network.includes('TOAST_DISMISS_MS = 4000'));
  assert.ok(network.includes('dismissToast'));
});

test('stale notices clear on refresh, reconnect and edit', async () => {
  const [network, pillar, dashboard, tdee] = await Promise.all([
    source('contexts/NetworkContext.tsx'),
    source('components/PillarScreen.tsx'),
    source('screens/DashboardScreen.tsx'),
    source('screens/subscreens/TDEECalculatorScreen.tsx'),
  ]);

  assert.ok(network.includes("current && current.tone !== 'online' ? null : current"));
  assert.ok(pillar.includes('dismissToast();'));
  assert.ok(pillar.includes('onRefresh={handleRefresh}'));
  assert.ok(dashboard.includes('dismissToast();'));
  assert.ok(tdee.includes('const editField = useCallback('));
});

test('form validation and submission errors render inline, never in the banner or snackbar', async () => {
  const inlineScreens = [
    'screens/subscreens/TDEECalculatorScreen.tsx',
    'screens/subscreens/MealPlannerScreen.tsx',
    'screens/subscreens/AIWorkoutScreen.tsx',
    'screens/subscreens/CreateCommunityPostScreen.tsx',
    'screens/subscreens/CommunityPostThreadScreen.tsx',
    'screens/subscreens/JournalScreen.tsx',
    'screens/subscreens/DadDaysSearchScreen.tsx',
    'screens/subscreens/MilestoneTrackerScreen.tsx',
    'screens/subscreens/SharedCalendarScreen.tsx',
    'screens/subscreens/WeeklyChallengeScreen.tsx',
    'screens/subscreens/ProSubscriptionScreen.tsx',
    'components/dashboard/DailyCheckInModal.tsx',
    'components/fitness/ActiveWorkout.tsx',
  ];
  const permissions = await source('screens/subscreens/HealthPermissionsScreen.tsx');
  assert.match(permissions, /if \(!result && screenActive\.current\) \{\s*Alert\.alert\(\s*'Unable to connect'/);
  assert.match(permissions, /Alert\.alert\(\s*'Unable to finish syncing'/);
  const files = await Promise.all(inlineScreens.map(source));

  for (let index = 0; index < files.length; index += 1) {
    assert.ok(
      files[index].includes('<InlineFormError'),
      `Missing inline form error slot in ${inlineScreens[index]}`,
    );
  }

  const inline = await source('components/InlineFormError.tsx');
  assert.ok(inline.includes('accessibilityRole="alert"'));
  assert.ok(inline.includes("surface = 'dark'"));
});

test('screen-level load failures render inline and are suppressed while offline', async () => {
  const [reporter, screenNotice, fitness, weekly, calendar, journal, planner] = await Promise.all([
    source('components/GlobalErrorToastReporter.tsx'),
    source('components/ScreenErrorNotice.tsx'),
    source('screens/FitnessScreen.tsx'),
    source('screens/subscreens/WeeklyChallengeScreen.tsx'),
    source('screens/subscreens/SharedCalendarScreen.tsx'),
    source('screens/subscreens/JournalScreen.tsx'),
    source('screens/subscreens/MealPlannerScreen.tsx'),
  ]);

  assert.ok(reporter.includes('<InlineFormError message={isOffline ? null : message} />'));
  assert.ok(screenNotice.includes('<InlineFormError message={isOffline ? null : message} />'));
  assert.match(fitness, /libraryProblem && !fitnessLibrary\.isOffline \? \([\s\S]*?\{libraryProblem\}<\/Text>[\s\S]*?label="Try again" onPress=\{\(\) => void refreshLibrary\(\)\}/);
  assert.ok(weekly.includes('<GlobalErrorToastReporter message={loadError} />'));
  assert.ok(calendar.includes('<GlobalErrorToastReporter message={loadError} />'));
  assert.ok(journal.includes('<GlobalErrorToastReporter message={journal.syncError ?? journal.error} />'));
  // e57ee13 removed the planner's library load entirely; its remaining errors render inline, muted offline.
  assert.equal(planner.includes('useFitnessLibrary'), false);
  assert.ok(planner.includes('<InlineFormError message={isOffline ? null : error ?? (accessCheckAttempted ? entitlement.verificationMessage : null)} />'));
});

test('network-only feature actions use connectivity notices rather than feature failure text offline', async () => {
  const guardedActions = [
    ['screens/subscreens/AIWorkoutScreen.tsx', "showOfflineAction('ai_workout')"],
    ['screens/subscreens/CookTogetherScreen.tsx', 'showOfflineAction("cook_together")'],
    ['screens/subscreens/MealPlannerScreen.tsx', "showOfflineAction('meal_plan')"],
    ['screens/subscreens/MilestoneTrackerScreen.tsx', "showOfflineAction('milestone_update')"],
    ['screens/subscreens/NotificationSettingsScreen.tsx', "showOfflineAction('notification_settings')"],
    ['screens/subscreens/ProfileScreen.tsx', "showOfflineAction('profile_photo')"],
    ['screens/subscreens/ProSubscriptionScreen.tsx', "showOfflineAction('subscriptions')"],
    ['screens/subscreens/SharedCalendarScreen.tsx', 'showOfflineAction("shared_calendar")'],
    ['screens/subscreens/TherapistDirectoryScreen.tsx', "showOfflineAction('therapist_booking')"],
    ['components/fitness/ActiveWorkout.tsx', "showOfflineAction('workout_log')"],
  ];

  for (const [path, expectedGuard] of guardedActions) {
    const file = await source(path);
    assert.ok(file.includes(expectedGuard), `Missing offline action guard in ${path}`);
    assert.equal(file.includes('showErrorNotice'), false, `Global feature error remains in ${path}`);
  }
});

test('Body sections remain flat and Bond keeps its approved Present Dad feature card', async () => {
  const [fitness, bond, presentDad] = await Promise.all([
    source('screens/FitnessScreen.tsx'),
    source('screens/BondScreen.tsx'),
    source('components/bond/PresentDadMode.tsx'),
  ]);

  // label → heading → supporting copy → action → divider
  assert.ok(fitness.includes('border-b border-border pb-lg'));
  for (const feature of ['Free workout', 'Meal planner']) {
    assert.ok(fitness.includes(feature), `Missing Body feature label: ${feature}`);
  }
  assert.equal(fitness.includes('rounded-card'), false);
  assert.equal(fitness.includes("from '../components/Card'"), false);

  assert.ok(bond.includes('<PresentDadMode'));
  assert.match(bond, /<BodyActionCard[\s\S]*?actionLabel="Open milestone tracker"/);
  assert.ok((await source('components/body/BodyActionCard.tsx')).includes('rounded-[24px] border border-lime/20 bg-surface'));
  assert.ok(presentDad.includes('Present Dad Mode'));
  assert.equal(bond.includes('PillarCard'), false);
});

test('the bottom navigation is untouched', async () => {
  const tabs = await source('navigation/BottomTabNavigator.tsx');

  for (const route of ['Fit', 'Mind', 'Home', 'Bond', 'Squad']) {
    assert.ok(tabs.includes(`name="${route}"`), `Missing bottom tab route: ${route}`);
  }
  assert.ok(tabs.includes('tabBar={(props) => <MockupTabBar {...props} />}'));
});
