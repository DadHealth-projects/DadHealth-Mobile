import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

// Rings stage 1: shared ring geometry and Today's score, list-row and health presentation.
// Mirrors the DadScoreCard day-one guarantees for the component Today now renders.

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
const react = { memo: (fn) => fn, useEffect() {}, useRef: (value) => ({ current: value }), Fragment: 'Fragment',
  createElement: (type, props, ...children) => (typeof type === 'function' ? type({ ...props, children }) : { type, props: { ...props, children } }) };
const reactMock = { ...react, default: react };
const theme = { colors: { lime: '#C8F55A', text: '#FFFFFF', olive: '#8FA66A', track: '#262626', textDisabled: '#6B6B6B',
  textSecondary: '#A3A3A3', surface: '#161616', warningTint: 'rgba(184, 74, 66, 0.2)', dark: '#0A0A0A' } };
theme.pillarColors = { mind: theme.colors.lime, body: theme.colors.text, bond: theme.colors.olive };
const scorePresentation = load('lib/scorePresentation.ts', {});
const scoreTrends = load('lib/scoreTrends.js', {});
const V4 = scorePresentation.DAILY_HEALTH_V4_MODEL;

function nodes(tree) {
  const out = [];
  const visit = (n) => { if (!n || typeof n !== 'object') return; if (Array.isArray(n)) { n.forEach(visit); return; } out.push(n); visit(n.props?.children); };
  visit(tree); return out;
}
const texts = (tree) => nodes(tree).filter((n) => n.type === 'Text')
  .map((n) => [n.props.children].flat(Infinity).filter((x) => typeof x === 'string' || typeof x === 'number').join(''))
  .filter(Boolean);

const ScoreRings = load('components/ui/ScoreRings.tsx', {
  react: reactMock, 'react-native': { View: 'View' },
  'react-native-svg': { __esModule: true, default: 'Svg', Circle: 'Circle' },
  '../../lib/scorePresentation': scorePresentation, '../../theme': theme,
}).default;
const arcs = (tree) => nodes(tree).filter((n) => n.type === 'Circle' && n.props.strokeLinecap === 'round');

test('rings draw Mind outer lime, Body middle white, Bond inner olive with round-capped canonical progress', () => {
  const tree = ScoreRings({ size: 200, values: { mind: 50, body: 100, bond: 25 } });
  const tracks = nodes(tree).filter((n) => n.type === 'Circle' && !n.props.strokeLinecap);
  assert.equal(tracks.length, 3);
  const drawn = arcs(tree);
  assert.deepEqual(drawn.map((arc) => arc.props.stroke), ['#C8F55A', '#FFFFFF', '#8FA66A']);
  const radii = drawn.map((arc) => arc.props.r);
  assert.ok(radii[0] > radii[1] && radii[1] > radii[2], 'outer to inner');
  const fraction = (arc) => 1 - arc.props.strokeDashoffset / (2 * Math.PI * arc.props.r);
  assert.deepEqual(drawn.map((arc) => Math.round(fraction(arc) * 100)), [50, 100, 25]);
  for (const arc of drawn) assert.match(arc.props.transform, /^rotate\(-90 100 100\)$/, 'starts at 12 o\'clock');
});

test('missing and zero scores draw the track only; V4 reaches a full ring at 95 points', () => {
  assert.equal(arcs(ScoreRings({ size: 160, values: { mind: null, body: 0, bond: null } })).length, 0);
  const full = arcs(ScoreRings({ size: 160, values: { mind: 95, body: null, bond: null }, scoreModelVersion: V4 }));
  assert.equal(full.length, 1); assert.equal(full[0].props.strokeDashoffset, 0);
});

test('highlight keeps canonical ring colours without changing their progress', () => {
  const drawn = arcs(ScoreRings({ size: 160, values: { mind: 60, body: 60, bond: 60 }, highlight: 'mind' }));
  assert.deepEqual(drawn.map(arc => arc.props.stroke), ['#C8F55A', '#FFFFFF', '#8FA66A']);
  const plain = arcs(ScoreRings({ size: 160, values: { mind: 60, body: 60, bond: 60 } }));
  assert.deepEqual(drawn.map(a => a.props.strokeDashoffset), plain.map(a => a.props.strokeDashoffset));
});

let ringValues = null;
const TodayScoreRings = load('components/dashboard/TodayScoreRings.tsx', {
  react: reactMock, 'react-native': { Pressable: 'Pressable', Text: 'Text', View: 'View', useWindowDimensions: () => ({ width: 390, fontScale: 1 }) },
  '@expo/vector-icons': { Feather: 'Feather' },
  '../ui/ScoreRings': { __esModule: true, default: (props) => { ringValues = props.values; return { type: 'ScoreRings', props }; } },
  '../../lib/scorePresentation': scorePresentation, '../../lib/scoreTrends': scoreTrends,
  '../../lib/analytics': { trackEvent() {} }, '../../theme': theme,
}).default;
const items = (values, trends = [null, null, null], warning = false) => ['Mind', 'Body', 'Bond'].map((label, i) => ({
  label, value: values[i], trend: trends[i], showNeutralTrend: true, warning: warning && i === 0,
}));
const warned = (tree) => nodes(tree).some((n) => n.props?.style?.backgroundColor === 'rgba(184, 74, 66, 0.2)');

test('day one: total and pillar scores show; trends and the comparison warning wait for the baseline', () => {
  const tree = TodayScoreRings({ score: 34, baselineBuilding: true, missingScore: '—', items: items([40, 22, 40], [3, -2, 0], true) });
  const shown = texts(tree);
  for (const value of ['34', '40%', '22%']) assert.ok(shown.includes(value), value);
  assert.deepEqual({ ...ringValues }, { mind: 40, body: 22, bond: 40 });
  assert.ok(shown.includes('Building first 7 day trend'));
  assert.ok(!shown.some((t) => /pts|↑|↓|→/.test(t)), 'no trend on day one');
  assert.ok(!warned(tree));
});

test('after the baseline, point trends and the warning return', () => {
  const tree = TodayScoreRings({ score: 34, baselineBuilding: false, missingScore: '—', items: items([40, 22, 40], [3, -2, null], true) });
  const shown = texts(tree);
  assert.ok(!shown.includes('Building first 7 day trend'));
  assert.ok(shown.includes('↑ 3 pts')); assert.ok(shown.includes('↓ 2 pts')); assert.ok(shown.includes('→'));
  assert.ok(warned(tree));
});

test('a genuine zero is shown; missing scores are labelled with empty rings, never a fabricated 0', () => {
  const zero = texts(TodayScoreRings({ score: 0, baselineBuilding: true, items: items([0, 0, 0]) }));
  assert.ok(zero.includes('0')); assert.ok(zero.includes('0%'));
  const missing = TodayScoreRings({ score: null, baselineBuilding: true, missingScore: '—', items: items([null, null, null]) });
  const shown = texts(missing);
  assert.ok(shown.includes('Not scored yet'));
  assert.equal(shown.filter(t => t === 'No score').length, 3);
  assert.ok(!shown.includes('0') && !shown.includes('0%'));
  assert.ok(!shown.some((t) => /^of /.test(t)), 'no "of N" beside a missing score');
  assert.deepEqual({ ...ringValues }, { mind: null, body: null, bond: null });
});

test('score errors hide every value, trend and ring and keep the existing copy', () => {
  const tree = TodayScoreRings({ score: 34, scoreUnavailable: true, baselineBuilding: false, items: items([40, 22, 40], [3, 1, 0], true) });
  const shown = texts(tree);
  assert.ok(shown.includes('Dad Health Score unavailable. Pull to refresh.'));
  assert.ok(!shown.some((t) => /34|40%|22%|pts|Building first/.test(t)));
  assert.deepEqual({ ...ringValues }, { mind: null, body: null, bond: null });
  assert.ok(!warned(tree));
});

test('V4 shows points without percentages, the band and the 95 maximum', () => {
  const shown = texts(TodayScoreRings({ score: 95, scoreModelVersion: V4, items: items([95, 95, 95]) }));
  assert.ok(shown.includes('95')); assert.ok(shown.includes('of 95')); assert.ok(shown.includes('Excellent'));
  assert.ok(!shown.includes('95%')); assert.ok(!shown.includes('of 100'));
  assert.ok(!texts(TodayScoreRings({ score: 95, scoreModelVersion: V4, scoreUnavailable: true, items: items([95, 95, 95]) })).includes('Excellent'));
});

test('the insights link opens score details and shows a lock only when access is confirmed false', () => {
  let opened = 0;
  const render = (locked) => TodayScoreRings({ score: 50, items: items([50, 50, 50]), proTease: 'Your insights', proTeaseLocked: locked, onInsightsPress: () => opened++ });
  const link = (tree) => nodes(tree).find((n) => n.type === 'Pressable' && n.props.accessibilityLabel?.startsWith('Your insights'));
  const locked = link(render(true));
  assert.equal(locked.props.accessibilityLabel, 'Your insights, Pro feature');
  assert.ok(nodes(locked).some((n) => n.type === 'Feather' && n.props.name === 'lock'));
  const open = link(render(false));
  assert.ok(!nodes(open).some((n) => n.type === 'Feather' && n.props.name === 'lock'));
  open.props.onPress(); assert.equal(opened, 1);
});

const ListRow = load('components/ui/ListRow.tsx', {
  react: reactMock, 'react-native': { Pressable: 'Pressable', Text: 'Text', View: 'View' },
  '@expo/vector-icons': { Feather: 'Feather' }, '../../theme': theme,
}).default;

test('ListRow is an accessible button with a chevron, lock, or custom trailing affordance', () => {
  let pressed = 0;
  const row = ListRow({ icon: 'file-text', title: 'Your weekly report', detail: 'View your weekly summary', onPress: () => pressed++ });
  assert.equal(row.type, 'Pressable'); assert.equal(row.props.accessibilityRole, 'button');
  assert.equal(row.props.accessibilityLabel, 'Your weekly report. View your weekly summary');
  row.props.onPress(); assert.equal(pressed, 1);
  assert.ok(nodes(row).some((n) => n.type === 'Feather' && n.props.name === 'chevron-right'));
  const locked = ListRow({ icon: 'shield', title: 'Freeze', locked: true, onPress() {} });
  assert.ok(nodes(locked).some((n) => n.type === 'Feather' && n.props.name === 'lock'));
  const disabled = ListRow({ icon: 'award', title: 'No active challenge' });
  assert.equal(disabled.props.disabled, true);
  assert.ok(!nodes(disabled).some((n) => n.type === 'Feather' && n.props.name === 'chevron-right'));
});

const HealthSnapshotCard = load('components/dashboard/HealthSnapshotCard.tsx', {
  react: reactMock, 'react-native': { Pressable: 'Pressable', Text: 'Text', View: 'View', useWindowDimensions: () => ({ fontScale: 1 }) },
  '@expo/vector-icons': { Feather: 'Feather', MaterialCommunityIcons: 'MaterialCommunityIcons' },
  '../ui/Surface': { __esModule: true, default: (props) => ({ type: 'Surface', props }) },
  '../ui/SectionLabel': { __esModule: true, default: (props) => ({ type: 'Text', props }) },
  '../DailyHealthBreakdown': {
    sourceLabel: (source) => ({ apple_health: 'Apple Health', health_connect: 'Health Connect' })[source] ?? 'Recorded data',
    // Mirrors the real shared formatter (components/DailyHealthBreakdown.tsx formatSleepDuration).
    formatSleepDuration: (hours) => {
      if (hours == null) return 'Not recorded';
      let whole = Math.floor(hours); let minutes = Math.round((hours - whole) * 60);
      if (minutes === 60) { whole += 1; minutes = 0; }
      return `${whole}h ${minutes}m`;
    },
  },
  '../../theme': theme,
}).default;
const row = (changes) => ({ activity_date: '2026-12-13', steps: 7240, steps_source: 'apple_health', sleep_hours: 6.8,
  sleep_source: 'apple_health', imported_minutes: 30, imported_source: 'apple_health', manual_minutes: 5,
  workout_minutes: 0, effective_minutes: 35, movement_points: 0, sleep_points: 0, activity_points: 0, ...changes });

test('health snapshot labels the real source and shows only the account-local day', () => {
  const ios = texts(HealthSnapshotCard({ rows: [row({ activity_date: '2026-12-12', steps: 1 }), row()], todayDate: '2026-12-13', error: null, onSeeAll() {} }));
  assert.ok(ios.includes('From Apple Health'));
  for (const value of ['6h 48m', '7,240', '35 min']) assert.ok(ios.includes(value), value);
  const android = texts(HealthSnapshotCard({ rows: [row({ steps_source: 'health_connect', sleep_source: null, imported_source: null })], todayDate: '2026-12-13', error: null, onSeeAll() {} }));
  assert.ok(android.includes('From Health Connect')); assert.ok(!android.some((t) => t.includes('Apple')));
});

test('health snapshot never shows fabricated zeros for missing data and surfaces read failures', () => {
  const none = texts(HealthSnapshotCard({ rows: [row({ activity_date: '2026-12-12' })], todayDate: '2026-12-13', error: null, onSeeAll() {} }));
  assert.ok(none.includes("Today's activity"));
  assert.equal(none.filter((t) => t === 'Not recorded').length, 3);
  assert.ok(!none.some((t) => /^0/.test(t)));
  const unknownDay = texts(HealthSnapshotCard({ rows: [row()], todayDate: null, error: 'Could not update your daily health data. Please try again.', onSeeAll() {} }));
  assert.equal(unknownDay.filter((t) => t === 'Not recorded').length, 3);
  assert.ok(unknownDay.includes('Could not update your daily health data. Please try again.'));
  const partial = texts(HealthSnapshotCard({ rows: [row({ sleep_hours: null, steps: null })], todayDate: '2026-12-13', error: null, onSeeAll() {} }));
  assert.equal(partial.filter((t) => t === 'Not recorded').length, 2);
});

test('connectivity placement preserves full offline-action and genuine online-error messages', () => {
  let status = { isOffline: false, toast: null };
  const Toast = load('components/GlobalConnectivityToast.tsx', {
    react: reactMock, 'react-native': { Text: 'Text', View: 'View' },
    '@expo/vector-icons': { Feather: 'Feather' },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 44, bottom: 34 }) },
    '../contexts/NetworkContext': { useNetworkStatus: () => status }, '../theme': theme,
  }).default;
  assert.equal(Toast({ inTabBar: true }), null);
  status = { isOffline: true, toast: null };
  assert.ok(texts(Toast({ inTabBar: true })).includes("You're offline."));
  const action = 'This action needs a connection. Your saved activities are still available.';
  status.toast = { tone: 'neutral', message: action };
  const tab = Toast({ inTabBar: true });
  assert.ok(texts(tab).includes(action));
  assert.equal(tab.props.style.top, 52);
  assert.equal(nodes(tab).find(n => n.type === 'Text').props.numberOfLines, undefined);
  status = { isOffline: false, toast: { tone: 'error', message: 'Could not save. Please try again.' } };
  const pushed = Toast({});
  assert.ok(texts(pushed).includes(status.toast.message));
  assert.ok(!texts(pushed).some(text => text.includes("You're offline")));
  assert.equal(pushed.props.style.top, 52);
  assert.equal(pushed.props.style.position, 'absolute');
  assert.equal(pushed.props.pointerEvents, 'none');
});

test('scroll clearance grows with a wrapped tab notice and includes device safe area', () => {
  let height = undefined;
  let bottom = 0;
  const layout = load('navigation/tabBarLayout.ts', {
    react: { ...reactMock, useContext: () => height },
    'react-native': { useWindowDimensions: () => ({ fontScale: 1 }) },
    '@react-navigation/bottom-tabs': { BottomTabBarHeightContext: {} },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom }) },
  });
  const initial = layout.useTabBarClearance();
  height = 230; bottom = 34;
  assert.equal(layout.useTabBarClearance(), 280);
  assert.ok(layout.useTabBarClearance() > initial);
  height = 20;
  assert.ok(layout.useTabBarClearance() >= 34 + 68 + 14 + 56 + 16, 'initial native bar estimate cannot hide the Log button');
});

test('Dashboard section summaries preserve zero, missing scores, server version and unavailable state', () => {
  const utils = load('lib/dashboard.utils.ts', { './calendarWeek': {} });
  const Heading = load('components/dashboard/DashboardSectionHeading.tsx', {
    react: reactMock, 'react-native': { Text: 'Text', View: 'View' },
    '../../lib/dashboard.utils': utils,
    '../ui/Surface': { __esModule: true, default: 'Surface' },
    './TodayScoreRings': { __esModule: true, default: 'Score' },
  }).default;
  const data = { totalScore: 0, mindScore: 0, bodyScore: null, bondScore: 0,
    scoreModelVersion: V4, scoreError: null, baselineAvailable: false };
  const props = nodes(Heading({ title: 'Body', subtitle: 'Today', data, highlight: 'body' })).find(n => n.type === 'Score').props;
  assert.equal(props.score, 0); assert.equal(props.highlight, 'body');
  assert.equal(props.items[0].value, 0); assert.equal(props.items[1].value, null);
  assert.equal(props.scoreModelVersion, V4); assert.equal(props.baselineBuilding, true);
  const missing = nodes(Heading({ title: 'Mind', subtitle: '', data: null })).find(n => n.type === 'Score').props;
  assert.equal(missing.score, null); assert.ok(missing.items.every(item => item.value === null));
  const failed = nodes(Heading({ title: 'Bond', subtitle: '', data: { ...data, scoreError: 'Failed' } })).find(n => n.type === 'Score').props;
  assert.equal(failed.scoreUnavailable, true); assert.equal(failed.baselineBuilding, false);
});
