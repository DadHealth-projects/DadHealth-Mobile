import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);

async function source(path) {
  return readFile(new URL(path, root), 'utf8');
}

test('the shared contract defines exactly seven upgrade moments', async () => {
  const moments = await source('lib/proMoments.ts');

  const block = /export const PRO_MOMENTS[^=]*= \{([\s\S]*?)\n\};/.exec(moments)?.[1] ?? '';
  assert.ok(block.length > 0, 'PRO_MOMENTS block not found');
  assert.equal((block.match(/\n {4}cta: /g) ?? []).length, 7);

  for (const id of ['score', 'checkIn', 'aiWorkout', 'dadDays', 'weeklyReport', 'progressTrends', 'dadDaysCounter']) {
    assert.ok(new RegExp(`\\n  ${id}: \\{`).test(block), `Missing upgrade moment: ${id}`);
  }
});

test('each upgrade moment preserves its approved wording', async () => {
  const moments = await source('lib/proMoments.ts');

  const copy = [
    'Pro members get personalised insights, weekly trends and recommendations.',
    'Get a personalised plan based on your mood, activity and Dad Health Score.',
    "We'll build your workout around you.",
    "Child's age · Budget · Time available · Distance · What they enjoy",
    'Your week in Dad Health',
    'Get unlimited personalised Dad Days searches.',
  ];
  for (const line of copy) {
    assert.ok(moments.includes(line), `Missing approved copy: ${line}`);
  }
  assert.ok(moments.includes("cta: 'Unlock my insights'"));
  assert.ok(moments.includes("cta: 'Unlock AI workouts'"));
  assert.ok(moments.includes("cta: 'Personalise my Dad Days'"));
  assert.ok(moments.includes("cta: 'View your trends'"));
  assert.ok(moments.includes("cta: 'Upgrade to Pro'"));
});

test('explicit membership entries preserve feature routes without promotional prompts', async () => {
  const [dashboard, checkIn, weekly, aiWorkout, dadDays, scoreDetails, manager] = await Promise.all([
    source('screens/DashboardScreen.tsx'),
    source('components/dashboard/CheckInFollowUp.tsx'),
    source('components/dashboard/WeeklyReportCard.tsx'),
    source('screens/subscreens/AIWorkoutScreen.tsx'),
    source('screens/subscreens/DadDaysSearchScreen.tsx'),
    source('components/dashboard/ScoreDetailSheet.tsx'),
    source('contexts/UpgradeMomentContext.tsx'),
  ]);

  assert.match(dashboard, /openPro\('checkIn', 'Personalised Mind Plan', 'cta', 'mind_plan'/);
  // Since f734767 the weekly report upgrade opens the Pro screen directly after the sheet closes.
  assert.ok(dashboard.includes("openPro('weeklyReport', 'Your weekly report', 'lock', 'weekly_report')"));
  assert.ok(checkIn.includes('onPress={onPlan}'));
  assert.ok(checkIn.includes("accessibilityLabel={planAccess === false ? 'Build my plan. Membership required.' : 'Build my plan'}"));
  // Since 263ebc7 the weekly report entry is the dashboard's openPro('weeklyReport', ...) asserted above,
  // reached from inside the opened report; the Today card itself carries no Pro moment.
  assert.equal(weekly.includes('PRO_MOMENTS'), false);
  // The AI Workout entry renders the shared Pro moment rather than a local id.
  assert.ok(aiWorkout.includes('moment={PRO_MOMENTS.aiWorkout}'));
  assert.doesNotMatch(dadDays, /requestMoment/);
  assert.match(manager, /request.trigger !== 'explicit'/);
  assert.match(scoreDetails, /label="View membership" onPress=\{onUpgrade\}/);
});

test('check-in keeps the recommendation and Build My Plan action', async () => {
  const [advice, followUp, dashboard] = await Promise.all([
    source('lib/checkInRecommendation.js'),
    source('components/dashboard/CheckInFollowUp.tsx'),
    source('screens/DashboardScreen.tsx'),
  ]);

  assert.ok(advice.includes("\"You're feeling stressed today.\""));
  assert.ok(advice.includes('stressLevel >= 4'));
  const recommendation = followUp.indexOf('advice.primary.recommendation');
  const action = followUp.indexOf('onAction(advice.primary.action.action)');
  const plan = followUp.indexOf('title="Build my plan"');
  const openPlan = followUp.indexOf('onPress={onPlan}');
  assert.ok([recommendation, action, plan, openPlan].every(index => index >= 0));
  assert.ok(recommendation < action);
  // Rings stage 1: the free recommendation is a secondary pill; Build my plan is a shared list row.
  assert.ok(followUp.includes('<PillButton'));
  assert.ok(followUp.includes('variant="secondary"'));
  assert.ok(followUp.includes('<ListRow'));
  assert.ok(action < plan && plan < openPlan);
  assert.ok(followUp.includes("planAccess === false ? 'Build my plan. Membership required.' : 'Build my plan'"));
  assert.doesNotMatch(followUp, /ProBadge|Dad Health Pro/);
  // Subtitle copy changed in fa529f1; Rings stage 1 shows it as the row detail.
  assert.ok(followUp.includes('detail="A seven-day plan shaped around your goals."'));
  assert.ok(dashboard.includes('<CheckInFollowUp'));
  assert.ok(dashboard.includes('planAccess={buildMyPlanAccess}'));
  assert.match(dashboard, /openPro\('checkIn'/);
  // f734767 derives checkedInToday (null while unknown) before rendering the follow-up.
  assert.ok(dashboard.includes('{checkedInToday ? ('));
});

test('Dad Days has no local monthly quota', async () => {
  const dadDays = await source('screens/subscreens/DadDaysSearchScreen.tsx');

  assert.doesNotMatch(dadDays, /FREE_LIMIT|searchesUsedLabel|searches remaining/);
  assert.match(dadDays, /dadDaysRequest\(WEB_URL, owner, \{/);
});

test('Dad Days presents a real server refusal inline without an upgrade', async () => {
  const dadDays = await source('screens/subscreens/DadDaysSearchScreen.tsx');

  assert.equal(dadDays.includes("searchesUsed === FREE_LIMIT - 1"), false);
  assert.equal(dadDays.includes('moment={PRO_MOMENTS.dadDays}'), false);
  assert.equal(dadDays.includes('<ProUpgradeSection'), false);
  assert.equal(dadDays.includes("id: 'dadDays'"), false);
  assert.doesNotMatch(dadDays, /requestMoment|showSearchLimit/);
  assert.match(dadDays, /setSearchError\(error.message\)/);
  // The response is parsed into a typed DadDaysRequestError (dc4a932); the screen checks its code.
  assert.ok(dadDays.includes("error instanceof DadDaysRequestError && error.status === 403 && error.code === 'search_limit_reached'"));
});

test('Moment 5 follows Body progress context and keeps the canonical score row free', async () => {
  const body = await source('screens/FitnessScreen.tsx');

  const bodyScoreRow = await source('components/dashboard/DashboardSectionHeading.tsx');
  assert.match(body, /<DashboardSectionHeading title="Body"[^>]*data=\{data\} highlight="body"/);
  assert.ok(bodyScoreRow.includes('body_score: data?.bodyScore ?? null'));
  assert.ok(bodyScoreRow.includes('trend: data?.bodyWeekChange'));
  assert.ok(bodyScoreRow.includes('scoreUnavailable={signedIn && (!data || Boolean(data.scoreError))}'));
  assert.ok(bodyScoreRow.includes('baselineBuilding={Boolean(data && !data.scoreError && !data.baselineAvailable)}'));
  assert.doesNotMatch(bodyScoreRow, /useEntitlement|trendsAccess/);
  const stats = body.indexOf('Activity overview');
  const moment = body.indexOf("source: 'fitness_membership'");
  assert.ok(stats >= 0 && moment >= 0);
  assert.ok(stats < moment);
  assert.match(body, /standalone && hasUser/);
  assert.ok(body.includes('trendsAccess === false'));
  assert.equal(body.includes('<GlobalErrorToastReporter message={fitnessLibrary.proError} />'), false);
  assert.doesNotMatch(body, /Want to see how|PRO_MOMENTS/);
  assert.match(body, /View membership/);
  assert.ok(bodyScoreRow.includes('scoreModelVersion='));
});

test('Body row renders historical percentages and daily points with accessible bands and trends', async () => {
  async function load(path, dependencies = {}) {
    const exports = {};
    const code = ts.transpile(await source(path), {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React,
    }, path);
    vm.runInNewContext(code, { exports, require: name => dependencies[name] });
    return exports;
  }
  const presentation = await load('lib/scorePresentation.ts');
  const { default: Row } = await load('components/dashboard/PillarScoreRow.tsx', {
    react: { __esModule: true, default: { createElement: (type, props, ...children) => ({type, props, children}) } },
    'react-native': {Text:'Text',View:'View'},
    '../../lib/scoreTrends': await load('lib/scoreTrends.js'),
    '../../lib/scorePresentation': presentation,
  });
  function text(node) {
    return node?.children ? node.children.map(text).join('') : node === false || node == null ? '' : String(node);
  }
  for (const model of ['body_bond_70_30_v3','daily_health_70_30_95_v4','daily_health_70_30_95_v5']) {
    const legacy = model === 'body_bond_70_30_v3';
    const maximum = legacy ? 100 : 95;
    assert.equal(presentation.getScoreMaximum(model),maximum);
    const render = (score, extra={}) => Row({pillar:'Body',score,scoreModelVersion:model,trend:2,...extra});
    for (const [score,band] of [[0,'Room to improve'],[50,'OK'],[60,'Better'],[69.6,'Good'],[80,'Great'],[maximum,'Excellent']]) {
      const row = render(score);
      const value = Math.round(score);
      assert.equal(text(row),'Body score'+(legacy ? value+'%' : value+'/95 · '+band)+'↑ 2 pts');
      assert.equal(row.props.accessibilityLabel,'Body score '+value+(legacy ? ' percent' : ' out of 95, '+band)+', trend ↑ 2 points');
    }
    for (const row of [render(null),render(NaN),render(80,{scoreUnavailable:true})]) {
      assert.equal(text(row),'Body score—');
      assert.equal(row.props.accessibilityLabel,'Body score unavailable');
    }
    const building = render(70,{baselineBuilding:true});
    assert.match(building.props.accessibilityLabel,/Building first 7 day trend$/);
    assert.doesNotMatch(text(building),/↑/);
  }
});

test('score trends use verified history without advertising positive movements', async () => {
  const details = await source('components/dashboard/ScoreDetailSheet.tsx');
  const moments = await source('lib/proMoments.ts');

  assert.doesNotMatch(details, /scoreTrendTease|proScoreTease/);
  assert.ok(moments.includes('by ${rounded} pts this week.'));
  assert.ok(moments.includes('score-point improvement'));
  assert.equal(details.match(/View membership/g)?.length, 1);
  assert.ok(details.includes('onPress={onUpgrade}'));
  assert.ok(details.includes('history = useDadScoreHistory(isPro ? sheetUserId : undefined)'));
  assert.doesNotMatch(details, /LockedPreview/);
  assert.equal(moments.includes('score by ${rounded}% this week.'), false);
});

test('AI workout uses the single screen and requires confirmed Pro or Trial access', async () => {
  const [screen, navigator] = await Promise.all([
    source('screens/subscreens/AIWorkoutScreen.tsx'),
    source('navigation/AppNavigator.tsx'),
  ]);

  assert.ok(screen.includes("entitlement.can('ai_workout')"));
  assert.ok(screen.includes('if (aiWorkoutAccess !== true) return'));
  assert.ok(screen.includes('ProUpgradeSection'));
  assert.equal(screen.includes('free_limit_reached'), false);
  assert.equal(screen.includes('PersonalisedAIWorkout'), false);
  assert.equal(navigator.includes('name="PersonalisedAIWorkout"'), false);
});

test('the weekly Sunday report is a Pro feature and never invents a week', async () => {
  const [report, card, dashboard, sheet] = await Promise.all([
    source('lib/weeklyReport.ts'),
    source('components/dashboard/WeeklyReportCard.tsx'),
    source('screens/DashboardScreen.tsx'),
    source('components/dashboard/WeeklyReportSheet.tsx'),
  ]);

  // Since 440bb4e the app reads the server's saved report and validates its 7-day week; it never builds one.
  assert.ok(report.includes('!isReportWeek(period.weekStart) || !isReportWeek(period.weekEndExclusive)'));
  assert.ok(report.includes('Date.parse(period.weekEndExclusive) - Date.parse(period.weekStart) !== 7 * 86400000'));
  assert.ok(report.includes('Your scores are here. Week-on-week trends will appear when previous-week data is available.'));
  assert.ok(report.includes('score: Math.round(source.mindScore ?? 0)'));
  assert.ok(report.includes('const trend = formatScoreTrend(change);'));
  assert.ok(report.includes('ACTION_FOCUS[source.recommendedAction]'));
  // Since 263ebc7 the Today card is one entry for everyone (brief 02: Free teaser, Pro details).
  // It shows only the saved week's dates; Free/Pro detail is decided by the saved report's access.
  assert.ok(card.includes('reportDates(report.weekStart, report.weekEndExclusive)'));
  assert.equal(card.includes('buildWeeklyReport'), false);
  assert.equal(card.includes('<ProLockedPreview'), false);
  assert.ok(sheet.includes("const detail = report?.access === 'pro' ? report.details : undefined;"));
  assert.match(sheet, /report\.access === 'free' \? <PillButton label="View membership"/);
  assert.ok(sheet.includes('onPress={onUpgrade}'));
  assert.ok(dashboard.includes('if (isReportWeek(openWeeklyReport))'), 'deep links open only a valid saved week');
  assert.ok(dashboard.includes("openPro('weeklyReport'"));
  assert.ok(dashboard.includes('<WeeklyReportCard'));
});

test('conversion moments stay compact until the user asks for Pro', async () => {
  const [prompt, dashboard, aiWorkout, dadDays, weekly, scoreDetails] = await Promise.all([
    source('components/ProPromptModal.tsx'),
    source('screens/DashboardScreen.tsx'),
    source('screens/subscreens/AIWorkoutScreen.tsx'),
    source('screens/subscreens/DadDaysSearchScreen.tsx'),
    source('components/dashboard/WeeklyReportCard.tsx'),
    source('components/dashboard/ScoreDetailSheet.tsx'),
  ]);

  assert.ok(prompt.includes('Not now'));
  assert.ok(prompt.includes('onRequestClose={onDismiss}'));
  assert.ok(prompt.includes('onPress={onDismiss}'));
  assert.ok(dashboard.includes('proTease="Your insights"'));
  assert.ok(dashboard.includes('proTeaseLocked={scoreInsightsAccess === false}'));
  // The 403 parsing moved to lib/aiWorkout.ts; the screen reacts to the typed error code.
  assert.ok(aiWorkout.includes("cause.code === 'pro_required'"));
  assert.equal(aiWorkout.includes('free_limit_reached'), false);
  assert.doesNotMatch(dadDays, /searches used this month|dadDaysCounter/);
  assert.equal(dadDays.includes('<ProUpgradeSection'), false);
  // Since 263ebc7 the Today report card never sells Pro itself; Free sees the upgrade only inside the opened report.
  assert.equal(weekly.includes('onUpgrade'), false);
  assert.match(scoreDetails, /Score trends/);
  assert.match(scoreDetails, /reportStats.map/);
  assert.match(scoreDetails, /onPress=\{onUpgrade\}/);
});

test('streak protection keeps its approved presentation and uses server-owned state', async () => {
  const [sync, card] = await Promise.all([
    source('lib/offlineSync.ts'),
    source('components/dashboard/StreakCard.tsx'),
  ]);

  assert.doesNotMatch(sync, /countStreakDays/);
  assert.doesNotMatch(sync, /from\('user_streaks'\)[\s\S]{0,180}\.upsert/);
  assert.ok(card.includes('Streak protected'));
  assert.ok(card.includes('Freeze your streak once a week'));
  assert.ok(card.includes('freezeAccess === false && onUpgrade'));
  assert.doesNotMatch(card, /ProBadge|\slocked\s*\n\s*icon=/);
});

test('Today plan and streak actions have no tier badges', async () => {
  const [plan, streak] = await Promise.all([
    source('components/dashboard/CheckInFollowUp.tsx'),
    source('components/dashboard/StreakCard.tsx'),
  ]);
  for (const row of [plan, streak]) {
    assert.doesNotMatch(row, /ProBadge|Dad Health Pro/);
    assert.match(row, /Membership required/);
  }
  assert.ok(streak.includes('freezeAccess === false && onUpgrade ? ('));
});

test('Share Report remains available to Free without including Pro monthly report details', async () => {
  const [sheet, sharing] = await Promise.all([
    source('components/dashboard/ScoreDetailSheet.tsx'),
    source('lib/reportSharing.ts'),
  ]);
  assert.match(sheet, /<Text[^>]*>Share report<\/Text>/);
  assert.doesNotMatch(sheet, /\{isPro \? <View>[\s\S]*?Share report/);
  assert.match(sheet, /isPro \? report\.report : null/);
  assert.match(sharing, /report\?: ProgressReport \| null/);
  assert.match(sharing, /\.\.\.\(report \?/);
});

test('the free and Pro split matches the access contract', async () => {
  const [therapist, milestones, tdee, planner, scoreDetails, mind, dashboard] = await Promise.all([
    source('screens/subscreens/TherapistDirectoryScreen.tsx'),
    source('screens/subscreens/MilestoneTrackerScreen.tsx'),
    source('screens/subscreens/TDEECalculatorScreen.tsx'),
    source('screens/subscreens/MealPlannerScreen.tsx'),
    source('components/dashboard/ScoreDetailSheet.tsx'),
    source('screens/MindScreen.tsx'),
    source('screens/DashboardScreen.tsx'),
  ]);

  // Mind free column: therapist directory is not behind Pro.
  assert.equal(therapist.includes('directory.isPro'), false);

  // Bond free column: milestone logging is free, photos are the Pro layer.
  assert.ok(milestones.includes("<LimeButton label={editingId ? 'Update milestone' : 'Save milestone'}"));
  assert.ok(milestones.includes('PRO_LOCKS.milestonePhotos'));
  assert.ok(milestones.includes('{effectiveIsPro ? <Pressable onPress={() => void pickPhoto(milestone.id)}'));

  assert.match(tdee, /tdeeAccess === true/);
  assert.doesNotMatch(tdee, /PRO_LOCKS.fullTdee/);
  assert.ok(tdee.includes("entitlement.can('full_tdee')"));
  assert.ok(planner.includes('PRO_LOCKS.mealPlanner'));
  assert.ok(scoreDetails.includes('{reportStats.map(([value, label])'));
  assert.ok(scoreDetails.includes('!isPro && entitlementKnown ?'));
  assert.ok(scoreDetails.includes('badgeData.earnedCount === 0'));
  assert.ok(mind.includes('<MindPlanLockedCard'));
  assert.ok(mind.includes('planAccess === false'));
  assert.match(mind, /planAccess = .*state === 'locked' \? false/);
  assert.ok(mind.includes("actionLabel={trendsAccess === false ? 'View mood trends' : undefined}"));
  assert.equal(dashboard.includes('PRO_LOCKS.moodTrends'), false);
});

test('access recovery controls contain no badges or locked content', async () => {
  const [section, preview, moments] = await Promise.all([
    source('components/ProUpgradeSection.tsx'),
    source('components/ProLockedPreview.tsx'),
    source('lib/proMoments.ts'),
  ]);

  for (const component of [section, preview]) {
    assert.match(component, /label="View membership" onPress=\{onPress\}/);
    assert.doesNotMatch(component, /ProBadge|name="lock"|\{children\}|<Image|moment.cta/);
  }
  assert.equal(moments.includes('🚨'), false);
  assert.equal(moments.includes('UPGRADE TO PRO'), false);
});

test('the paywall is the only place Pro is sold', async () => {
  const [navigator, paywall] = await Promise.all([
    source('navigation/AppNavigator.tsx'),
    source('screens/subscreens/ProSubscriptionScreen.tsx'),
  ]);

  // No paywall on first open: it is a pushed screen, never the initial route.
  assert.ok(navigator.includes("initialRouteName = 'Tabs'"));
  assert.match(paywall, /title="Choose your plan"/);
  const annual = paywall.indexOf('title="Annual"'), monthly = paywall.indexOf('title="Monthly"');
  assert.ok(annual >= 0 && monthly >= 0);
  assert.ok(annual < monthly);
  assert.ok(paywall.includes('Start my 7-day free trial'));
  assert.match(paywall, /Monthly and annual membership include the same features/);
});
