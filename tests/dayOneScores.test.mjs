import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { mergeDashboardRefreshState } from '../lib/dashboardRefreshState.js';

// Client-approved 2026-11-23: valid scores are visible from day one for every
// account; week-on-week trends wait for the server's baseline.

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
function load(path, mocks) {
  const exports = {};
  const module = { exports };
  vm.runInNewContext(ts.transpileModule(read(path), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React,
  } }).outputText, { exports, module, Math, Number, String, Object, Array, require(name) {
    assert.ok(name in mocks, `Unexpected dependency: ${name}`); return mocks[name];
  } });
  return module.exports;
}
const react = { memo: (fn) => fn, useEffect() {}, useRef: (value) => ({ current: value }),
  createElement: (type, props, ...children) => (typeof type === 'function' ? type({ ...props, children }) : { type, props: { ...props, children } }) };
const reactMock = { ...react, default: react };
const scoreTrends = load('lib/scoreTrends.js', {});
const native = { Pressable: 'Pressable', Text: 'Text', View: 'View', useWindowDimensions: () => ({ width: 390 }) };
const icons = { Feather: 'Feather', MaterialCommunityIcons: 'MaterialCommunityIcons' };

// Rings stage 1: DadScoreCard was retired; Today and Score details render TodayScoreRings.
// Its ring progress inputs replace the old bar widths (ring geometry: tests/ringsFoundation.test.mjs).
let ringValues = null;
const ScoreCard = load('components/dashboard/TodayScoreRings.tsx', {
  react: reactMock, 'react-native': { ...native, useWindowDimensions: () => ({ width: 390, fontScale: 1 }) }, '@expo/vector-icons': icons,
  '../../lib/scoreTrends': scoreTrends, '../../lib/analytics': { trackEvent() {} },
  '../../lib/scorePresentation': load('lib/scorePresentation.ts', {}),
  '../ui/ScoreRings': { __esModule: true, default: (props) => { ringValues = { ...props.values }; return { type: 'ScoreRings', props }; } },
  '../../theme': { colors: { warningTint: 'rgba(184, 74, 66, 0.2)', surface: '#161616' }, pillarColors: {} },
}).default;
const DadScoreCard = (props) => { ringValues = null; return ScoreCard(props); };
const NO_RINGS = { mind: null, body: null, bond: null };
const PillarScoreRow = load('components/dashboard/PillarScoreRow.tsx', {
  react: reactMock, 'react-native': native, '../../lib/scoreTrends': scoreTrends,
  '../../lib/scorePresentation': load('lib/scorePresentation.ts', {}),
}).default;
const BondScoreCard = load('components/bond/BondScoreCard.tsx', {
  react: reactMock, 'react-native': native, '@expo/vector-icons': icons,
  '../../theme': { colors: { dark: '#0A0A0A' } }, '../../lib/scoreTrends': scoreTrends,
  '../../lib/scorePresentation': load('lib/scorePresentation.ts', {}),
}).default;

function nodes(tree) {
  const out = [];
  const visit = (n) => { if (!n || typeof n !== 'object') return; if (Array.isArray(n)) { n.forEach(visit); return; } out.push(n); visit(n.props?.children); };
  visit(tree); return out;
}
/** Each Text node's string pieces joined exactly as rendered. */
const texts = (tree) => nodes(tree).filter((n) => n.type === 'Text')
  .map((n) => [n.props.children].flat(Infinity).filter((x) => typeof x === 'string' || typeof x === 'number').join(''))
  .filter(Boolean);
const bars = (tree) => nodes(tree).filter((n) => typeof n.props?.style?.width === 'string').map((n) => n.props.style.width);
const items = (values, trends = [null, null, null], warning = false) => ['Mind', 'Body', 'Bond'].map((label, i) => ({
  label, value: values[i], trend: trends[i], warning: warning && i === 0,
}));

test('day one: total and pillar scores, and their bars, show while only trends wait for the baseline', () => {
  const tree = DadScoreCard({ score: 34, baselineBuilding: true, missingScore: '—', items: items([40, 22, 40], [3, -2, 0], true) });
  const shown = texts(tree);
  for (const value of ['34', '40%', '22%']) assert.ok(shown.includes(value), value);
  assert.deepEqual(ringValues, { mind: 40, body: 22, bond: 40 });
  assert.ok(shown.includes('Building first 7 day trend'));
  assert.ok(!shown.some((t) => /pts|↑|↓|→|·/.test(t)), 'no trend or placeholder on day one');
  assert.ok(!nodes(tree).some((n) => n.props?.style?.backgroundColor === 'rgba(184, 74, 66, 0.2)'), 'comparison warning waits for baseline');
});

test('after the baseline, trends and warnings return and the baseline message goes', () => {
  const tree = DadScoreCard({ score: 34, baselineBuilding: false, missingScore: '—', items: items([40, 22, 40], [3, -2, null], true) });
  const shown = texts(tree);
  assert.ok(!shown.includes('Building first 7 day trend'));
  assert.ok(shown.some((t) => t.includes('3 pts')));
  assert.ok(shown.some((t) => t.includes('2 pts')));
  assert.ok(nodes(tree).some((n) => n.props?.style?.backgroundColor === 'rgba(184, 74, 66, 0.2)'));
});

test('a genuine zero is shown; a missing score is labelled, never a fabricated 0', () => {
  const zero = texts(DadScoreCard({ score: 0, baselineBuilding: true, missingScore: '—', items: items([0, 0, 0]) }));
  assert.ok(zero.includes('0')); assert.ok(zero.includes('0%'));
  const missing = DadScoreCard({ score: null, baselineBuilding: true, missingScore: '—', items: items([null, null, null]) });
  const shown = texts(missing);
  assert.ok(shown.includes('Not scored yet') && shown.filter(t => t === 'No score').length === 3); assert.ok(!shown.includes('0') && !shown.includes('0%'));
  assert.deepEqual(ringValues, NO_RINGS);
});

test('loading placeholder and score errors stay distinct from day-one scores', () => {
  const loading = texts(DadScoreCard({ score: null, missingScore: '—', missingItemValue: '—', items: items([null, null, null]) }));
  assert.ok(loading.includes('Not scored yet'));
  assert.equal(loading.filter(t => t === 'No score').length, 3);
  assert.ok(!loading.includes('Building first 7 day trend'));
  const failed = DadScoreCard({ score: 34, scoreUnavailable: true, baselineBuilding: false, missingScore: '—', items: items([40, 22, 40], [3, 1, 0]) });
  const shown = texts(failed);
  assert.ok(shown.includes('Dad Health Score unavailable. Pull to refresh.'));
  assert.ok(!shown.some((t) => /34|40%|22%|pts|Building first/.test(t)));
  assert.deepEqual(ringValues, NO_RINGS);
});

test('canonical scores remain visible and insights open without a promotional lock', () => {
  const today = read('screens/DashboardScreen.tsx'), sheet = read('components/dashboard/ScoreDetailSheet.tsx');
  const rings = read('components/dashboard/TodayScoreRings.tsx');
  for (const source of [today, sheet, rings]) assert.doesNotMatch(source, /lockedValues/);
  assert.doesNotMatch(sheet, /<LockedPreview/);
  assert.match(sheet, /!isPro && entitlementKnown \? <PillButton label="View membership" onPress=\{onUpgrade\}/);
  assert.match(sheet, /useDadScoreHistory\(isPro \? sheetUserId : undefined\)/);
  assert.match(sheet, /useProgressReport\(sheetUserId, isPro\)/);
  assert.match(sheet, /\{isPro \? <>[\s\S]*?Score trends[\s\S]*?reportStats\.map[\s\S]*?<\/> : null\}/);
  let opened = 0;
  const tree = DadScoreCard({ score: 34, baselineBuilding: true, items: items([40, 22, 40]), proTease: 'Your insights', proTeaseLocked: true, onInsightsPress() { opened++; } });
  assert.ok(texts(tree).includes('34'));
  assert.deepEqual(ringValues, { mind: 40, body: 22, bond: 40 });
  assert.ok(!nodes(tree).some(n => n.props.name === 'lock'));
  nodes(tree).find(n => n.props.accessibilityLabel === 'Your insights').props.onPress();
  assert.equal(opened, 1);
});

test('candidate partial scores preserve measured zero and suppress incomplete recommendations', () => {
  const { availableScores, getScoreBreakdown, getDashboardScore } = load('lib/dashboard.utils.ts', { './calendarWeek': {} });
  const version = 'daily_health_70_30_95_v5';
  for (const missing of ['mind', 'body', 'bond']) {
    const input = { mind_score: 0, body_score: 15, bond_score: 20, total_score: null,
      mind_has_data: true, body_has_data: true, bond_has_data: true,
      [missing + '_has_data']: false, weakest_pillar: missing, recommended_action: 'body_workout' };
    const row = availableScores(input);
    assert.equal(row.weakest_pillar, null);
    assert.equal(row.recommended_action, null);
    assert.equal(availableScores({ ...input, recommended_action: 'checkin' }).recommended_action, 'checkin');
    const scores = getScoreBreakdown(row, true);
    const props = { scoreModelVersion: version, score: getDashboardScore(row, true),
      items: items([scores.mind, scores.body, scores.bond]), baselineBuilding: true };
    for (const layout of ['hero', 'compact', 'section']) {
      const tree = DadScoreCard({ ...props, layout });
      assert.ok(texts(tree).includes('Building your score'));
      assert.deepEqual(ringValues, { mind: 0, body: 15, bond: 20, [missing]: null });
      assert.ok(!nodes(tree).some(n => n.props.accessibilityLabel?.includes('Building your score of')));
    }
    const failed = texts(DadScoreCard({ ...props, scoreUnavailable: true }));
    assert.ok(failed.includes('Dad Health Score unavailable. Pull to refresh.'));
    assert.ok(!failed.includes('Building your score'));
  }
  const complete = DadScoreCard({ scoreModelVersion: version, score: 0, items: items([0, 0, 0]), baselineBuilding: true });
  assert.ok(texts(complete).includes('0'));
  assert.ok(texts(complete).includes('Building first 7 day trend'));
  assert.ok(!texts(complete).includes('Building your score'));
});

test('Mind and Body rows show the rounded score from day one with the baseline message in the trend slot', () => {
  const dayOne = PillarScoreRow({ pillar: 'Mind', score: 42.6, trend: 5, baselineBuilding: true });
  assert.deepEqual(texts(dayOne), ['Mind score', '43%', 'Building first 7 day trend']);
  assert.equal(dayOne.props.accessibilityLabel, 'Mind score 43 percent. Building first 7 day trend');
  const later = PillarScoreRow({ pillar: 'Body', score: 60, trend: 4, baselineBuilding: false });
  assert.ok(texts(later).includes('60%')); assert.ok(texts(later).some((t) => t.includes('4 pts')));
  assert.ok(!texts(later).includes('Building first 7 day trend'));
  assert.ok(texts(PillarScoreRow({ pillar: 'Body', score: 0, trend: null, baselineBuilding: true })).includes('0%'));
  for (const props of [{ score: null }, { score: 50, scoreUnavailable: true }]) {
    const row = PillarScoreRow({ pillar: 'Mind', trend: 3, baselineBuilding: true, ...props });
    assert.deepEqual(texts(row), ['Mind score', '—'], JSON.stringify(props));
    assert.equal(row.props.accessibilityLabel, 'Mind score unavailable');
  }
});

test('pillar trend label uses the right plural for screen readers', () => {
  const label = (trend) => PillarScoreRow({ pillar: 'Body', score: 60, trend, baselineBuilding: false }).props.accessibilityLabel;
  assert.equal(label(1), 'Body score 60 percent, trend ↑ 1 point');
  assert.equal(label(-1), 'Body score 60 percent, trend ↓ 1 point');
  assert.equal(label(4), 'Body score 60 percent, trend ↑ 4 points');
  assert.equal(label(0), 'Body score 60 percent, trend → 0 points');
});

test('Bond card shows the score and bar from day one; trends wait; missing and failed reads are "—"', () => {
  const dayOne = BondScoreCard({ score: 18.4, trend: 6, baselineBuilding: true });
  const shown = texts(dayOne);
  assert.ok(shown.includes('18')); assert.deepEqual(bars(dayOne), ['18%']);
  assert.ok(shown.includes('Building first 7 day trend')); assert.ok(!shown.some((t) => t.includes('pts')));
  const later = texts(BondScoreCard({ score: 18, trend: 6, baselineBuilding: false }));
  assert.ok(later.some((t) => t.includes('6 pts'))); assert.ok(!later.includes('Building first 7 day trend'));
  for (const props of [{ score: null }, { score: 40, scoreUnavailable: true }]) {
    const card = BondScoreCard({ trend: 2, baselineBuilding: true, ...props });
    assert.ok(texts(card).includes('—'), JSON.stringify(props)); assert.ok(!texts(card).includes('0'));
    assert.deepEqual(bars(card), [], JSON.stringify(props));
  }
});

test('every score surface receives server baseline state and no longer gates values on it', () => {
  const today = read('screens/DashboardScreen.tsx'), sheet = read('components/dashboard/ScoreDetailSheet.tsx');
  const bond = read('screens/BondScreen.tsx');
  assert.match(today, /<TodayScoreRings\s+score=\{score\}\s+missingScore="—"\s+scoreUnavailable=\{Boolean\(data\.scoreError\)\}\s+baselineBuilding=\{!data\.scoreError && !data\.baselineAvailable\}/);
  assert.match(sheet, /items=\{items\}\s+scoreModelVersion=\{scoreModelVersion\}\s+missingScore="—"/);
  // The Bond logging hint helps new accounts too.
  assert.match(bond, /\{data && !data\.scoreError && \(bondScore == null \|\| bondScore === 0\) \? \(/);
  assert.doesNotMatch(bond, /data\?\.baselineAvailable && \(bondScore/);
});

test('saved activities refresh canonical scores only after the save is confirmed', () => {
  const workout = read('components/fitness/ActiveWorkout.tsx');
  const failure = workout.indexOf("setMessage('We could not log this session. Please try again.');");
  const refresh = workout.indexOf('void refreshDashboardForUser(userId);');
  const completion = workout.indexOf("supabase.from('workout_completions').insert");
  assert.ok([failure, refresh, completion].every(index => index >= 0));
  assert.ok(failure > 0 && refresh > failure && refresh < completion, 'workout refresh follows a confirmed session save');
  assert.equal(workout.split('refreshDashboardForUser(').length - 1, 1);

  const manual = read('screens/subscreens/ManualActivityLogScreen.tsx');
  const write = manual.indexOf('await createManualActivity(');
  const confirmed = manual.indexOf('setConfirmed(true);');
  const notify = manual.indexOf('notifyManualActivityChanged();');
  const reload = manual.indexOf('void refreshDashboardForUser(user.id)');
  const submitEnd = manual.indexOf('  const needsDuration', write);
  const receipt = manual.indexOf('<MessageModal success');
  const back = manual.indexOf('navigation.goBack();', receipt);
  const order = [write, confirmed, notify, reload, submitEnd, receipt, back];
  assert.ok(order.every((pos,i)=>pos>=0 && (!i || pos>order[i-1])));
  assert.doesNotMatch(manual.slice(write,submitEnd), /navigation\.goBack\(/);
  assert.match(manual.slice(receipt,back), /onDismissed=/);

  const hook = read('hooks/useDashboard.ts');
  const start = hook.indexOf('useEffect(() => subscribeOfflineSync((event) => {');
  const end = hook.indexOf('}), [userId]);', start);
  assert.ok(start >= 0 && end > start);
  const listener = hook.slice(start, end);
  assert.match(listener, /if \(!userId \|\| event\.userId !== userId\) return;/);
  assert.match(listener, /if \(event\.kind === 'daily_checkin'\) \{[\s\S]*?event\.status === 'synced'[\s\S]*?refreshDashboardForUser\(userId\);[\s\S]*?return;\s*\}/);
  assert.match(listener, /if \(\(event\.kind === 'journal_create' \|\| event\.kind === 'mind_reset_complete'\) && event\.status === 'synced'\) \{\s*void refreshDashboardForUser\(userId\);/);
  // A failed journal sync never shows the check-in sync error.
  assert.equal(listener.split('Your saved check-in could not be synced.').length - 1, 1);
  const message = listener.indexOf('Your saved check-in could not be synced.');
  const journal = listener.indexOf("event.kind === 'journal_create'");
  assert.ok(message >= 0 && journal >= 0);
  assert.ok(message < journal);

  const presentDad = read('components/bond/PresentDadMode.tsx');
  assert.match(presentDad, /if \(result\.status === 'completed'\) onScoreRefresh\(\);/);
});


const scorePresentation = load('lib/scorePresentation.ts', {});

const V4_MODEL = 'daily_health_70_30_95_v4';

test('candidate cache keeps scores and model together only for the current account', () => {
  const model = 'daily_health_70_30_95_v5';
  const partial = { totalScore: null, scoreModelVersion: model, mindScore: 0, bodyScore: 30,
    bondScore: null, scoreError: null, baselineAvailable: false };
  const failure = { totalScore: null, scoreModelVersion: null, scoreError: 'unavailable' };
  const cached = mergeDashboardRefreshState('a', 'a', partial, failure, { score: true });
  assert.equal(cached.scoreModelVersion, model);
  assert.equal(cached.mindScore, 0);
  assert.equal(cached.bodyScore, 30);
  assert.equal(cached.scoreError, null);
  assert.equal(cached.totalScore, null);
  assert.equal(mergeDashboardRefreshState('b', 'a', partial, failure, { score: true }), failure);
  const fresh = { ...partial, totalScore: 20, bondScore: 30 };
  assert.deepEqual(mergeDashboardRefreshState('a', 'a', cached, fresh, {}), fresh);
  assert.equal(scorePresentation.getScoreMaximum(model), 95);
  assert.equal(scorePresentation.getScoreMaximum(model + ':{}'), 95);
  assert.equal(scorePresentation.getScoreMaximum(model + '_unknown'), 100);
  assert.equal(scorePresentation.getScoreProgress(95, model), 100);
});

test('V4 score presentation preserves model maximum', () => {
  const { getScoreMaximum } = scorePresentation;

  assert.equal(getScoreMaximum(), 100);
  assert.equal(getScoreMaximum(null), 100);
  assert.equal(getScoreMaximum('body_bond_70_30_v3'), 100);
  assert.equal(getScoreMaximum(V4_MODEL), 95);
  assert.equal(getScoreMaximum(V4_MODEL + ':{}'), 95);
  assert.equal(getScoreMaximum(V4_MODEL + '_unknown'), 100);
});

test('V4 score bands respect displayed rounding boundaries', () => {
  const { getScoreBand } = scorePresentation;

  const cases = [
    [0, 'Room to improve'],
    [49.49, 'Room to improve'],
    [49.5, 'OK'],
    [50, 'OK'],
    [59.49, 'OK'],
    [59.5, 'Better'],
    [60, 'Better'],
    [69.49, 'Better'],
    [69.5, 'Good'],
    [70, 'Good'],
    [79.49, 'Good'],
    [79.5, 'Great'],
    [80, 'Great'],
    [89.49, 'Great'],
    [89.5, 'Excellent'],
    [90, 'Excellent'],
    [95, 'Excellent'],
  ];

  for (const [score, expected] of cases) {
    assert.equal(getScoreBand(score), expected, String(score));
  }
});

test('Missing and invalid scores never receive a V4 band', () => {
  for (const value of [
    null, undefined, NaN, Infinity, -Infinity, -1, 96, 100,
  ]) {
    assert.equal(scorePresentation.getScoreBand(value), null);
  }
});

test('Progress bars use the applicable model maximum', () => {
  const { getScoreProgress } = scorePresentation;

  assert.equal(getScoreProgress(95, V4_MODEL), 100);
  assert.equal(getScoreProgress(95), 95);
  assert.equal(getScoreProgress(100), 100);
  assert.equal(getScoreProgress(47.5, V4_MODEL), 50);
  assert.equal(getScoreProgress(0, V4_MODEL), 0);
  assert.equal(getScoreProgress(null, V4_MODEL), 0);
  assert.equal(getScoreProgress(NaN, V4_MODEL), 0);
  assert.equal(getScoreProgress(-1, V4_MODEL), 0);
});


test('Existing score card renders V4 values without percentage labels', () => {
  const tree = DadScoreCard({
    score: 95,
    scoreModelVersion: V4_MODEL,
    items: items([95, 95, 95]),
  });

  const shown = texts(tree);

  assert.ok(shown.includes('95'));
  assert.ok(shown.includes('of 95'));
  assert.ok(shown.includes('Excellent'));
  assert.ok(!shown.includes('95%'));
  assert.ok(!shown.includes('of 100'));
  // 95 V4 points fill each ring (getScoreProgress → 100%; geometry in ringsFoundation).
  assert.deepEqual(ringValues, { mind: 95, body: 95, bond: 95 });
  // The compact Score details layout applies the same rules.
  const compact = texts(DadScoreCard({ score: 95, scoreModelVersion: V4_MODEL, items: items([95, 95, 95]), layout: 'compact' }));
  for (const value of ['95', 'of 95', 'Excellent']) assert.ok(compact.includes(value), value);
  assert.ok(!compact.includes('95%'));
});

test('V4 card hides bands and progress when scores are unavailable, in both layouts', () => {
  for (const layout of ['hero', 'compact']) {
    const tree = DadScoreCard({
      score: 95,
      scoreModelVersion: V4_MODEL,
      items: items([95, 95, 95]),
      scoreUnavailable: true,
      layout,
    });

    assert.ok(!texts(tree).some(t => t.includes('Excellent')));
    assert.ok(texts(tree).includes('Dad Health Score unavailable. Pull to refresh.'));
    assert.deepEqual(ringValues, NO_RINGS);
  }
});

test('compact Score details layout keeps day-one, trend and warning rules', () => {
  const dayOne = DadScoreCard({ score: 34, baselineBuilding: true, items: items([40, 22, 40], [3, -2, 0], true), layout: 'compact' });
  const shown = texts(dayOne);
  for (const value of ['34', '40%', '22%', 'Building first 7 day trend']) assert.ok(shown.includes(value), value);
  assert.ok(!shown.some((t) => /pts|↑|↓|→/.test(t)));
  assert.ok(!nodes(dayOne).some((n) => n.props?.style?.backgroundColor === 'rgba(184, 74, 66, 0.2)'));
  const later = DadScoreCard({ score: 34, baselineBuilding: false, items: items([40, 22, 40], [3, -2, null], true), layout: 'compact' });
  assert.ok(texts(later).includes('↑ 3 pts')); assert.ok(texts(later).includes('↓ 2 pts'));
  assert.ok(nodes(later).some((n) => n.props?.style?.backgroundColor === 'rgba(184, 74, 66, 0.2)'));
  const missing = texts(DadScoreCard({ score: null, items: items([null, null, null]), layout: 'compact' }));
  assert.ok(missing.includes('Not scored yet')); assert.ok(!missing.includes('0'));
  assert.equal(missing.filter(t => t === 'No score').length, 3);
});


test('V5 pillar scores use points, spoken units and bands', () => {
  const props = {
    scoreModelVersion: 'daily_health_70_30_95_v5',
    score: 95,
    trend: null,
    baselineBuilding: true
  };

  for (const pillar of ['Mind', 'Body']) {
    const row = PillarScoreRow({ ...props, pillar });
    assert.ok(texts(row).includes('95/95 · Excellent'));
    assert.match(row.props.accessibilityLabel, /95 out of 95, Excellent/);
  }

  const card = BondScoreCard(props);
  assert.ok(texts(card).includes('out of 95'));
  assert.ok(texts(card).includes('Bond score · Excellent'));
  assert.deepEqual(bars(card), ['100%']);
});

test('V4 Mind and Body rows use actual points and score bands', () => {
  for (const pillar of ['Mind', 'Body']) {
    const row = PillarScoreRow({
      pillar,
      score: 89.1473,
      trend: null,
      scoreModelVersion: V4_MODEL,
      baselineBuilding: true,
    });

    assert.ok(texts(row).includes('89/95 · Great'));
    assert.ok(!texts(row).includes('89%'));
    assert.ok(row.props.accessibilityLabel.includes('89 out of 95, Great'));
    assert.ok(texts(row).includes('Building first 7 day trend'));
  }
});

test('V4 Bond card reaches full progress at 95 points', () => {
  const card = BondScoreCard({
    score: 95,
    trend: null,
    scoreModelVersion: V4_MODEL,
  });

  assert.ok(texts(card).includes('95'));
  assert.ok(texts(card).includes('out of 95'));
  assert.ok(texts(card).includes('Bond score · Excellent'));
  assert.deepEqual(bars(card), ['100%']);
});

test('V4 pillar errors and missing scores never display a band', () => {
  for (const state of [
    { score: null },
    { score: 95, scoreUnavailable: true },
  ]) {
    const row = PillarScoreRow({
      pillar: 'Mind',
      trend: null,
      scoreModelVersion: V4_MODEL,
      ...state,
    });

    assert.deepEqual(texts(row), ['Mind score', '—']);

    const card = BondScoreCard({
      trend: null,
      scoreModelVersion: V4_MODEL,
      ...state,
    });

    assert.ok(texts(card).includes('—'));
    assert.ok(!texts(card).some(t => t.includes('Excellent')));
    assert.deepEqual(bars(card), []);
  }
});

test('All three pillar screens receive canonical score model metadata', () => {
  for (const filename of [
    'screens/MindScreen.tsx',
    'screens/FitnessScreen.tsx',
    'screens/BondScreen.tsx',
  ]) {
    assert.ok(
      /<DashboardSectionHeading[^>]*data=\{data\}/.test(read(filename)) &&
        read('components/dashboard/DashboardSectionHeading.tsx').includes('scoreModelVersion={data?.scoreModelVersion}'),
      filename
    );
  }
});
