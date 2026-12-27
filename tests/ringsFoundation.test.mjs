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
theme.colors.oliveTint = '#2A3318';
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

test('Today highlights only the weakest tile, preserving all three arcs and warning priority', () => {
  const scores = items([77, 42, 67]);
  const render = () => TodayScoreRings({ score: 62, items: scores });
  const plain = arcs(render());
  scores[1].highlighted = true;
  const tree = render();
  assert.deepEqual(arcs(tree).map(a => a.props.stroke), ['#C8F55A', '#FFFFFF', '#8FA66A']);
  assert.deepEqual(arcs(tree).map(a => a.props.strokeDashoffset), plain.map(a => a.props.strokeDashoffset));
  const highlighted = nodes(tree).filter(n => n.props.style?.backgroundColor === theme.colors.oliveTint);
  assert.equal(highlighted.length, 1);
  assert.ok(texts(highlighted[0]).includes('Body'));
  scores[1].warning = true;
  assert.ok(warned(render()));
});

let ringValues = null;
const TodayScoreRings = load('components/dashboard/TodayScoreRings.tsx', {
  react: reactMock, 'react-native': { Pressable: 'Pressable', Text: 'Text', View: 'View', useWindowDimensions: () => ({ width: 390, fontScale: 1 }) },
  '@expo/vector-icons': { Feather: 'Feather' },
  '../ui/ScoreRings': { __esModule: true, default: (props) => { ringValues = props.values; return ScoreRings(props); } },
  '../../lib/scorePresentation': scorePresentation, '../../lib/scoreTrends': scoreTrends,
  '../../lib/analytics': { trackEvent() {} }, '../../theme': theme,
}).default;
const items = (values, trends = [null, null, null], warning = false) => ['Mind', 'Body', 'Bond'].map((label, i) => ({
  label, value: values[i], trend: trends[i], warning: warning && i === 0,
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
  assert.ok(shown.includes('↑ 3 pts')); assert.ok(shown.includes('↓ 2 pts')); assert.ok(!shown.includes('→'));
  const steady = TodayScoreRings({ score: 34, items: items([40, 22, 40], [0, null, null]) });
  assert.ok(texts(steady).includes('→ 0 pts'));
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

test('the insights link opens score details without promotional locks in either state', () => {
  let opened = 0;
  const render = (locked) => TodayScoreRings({ score: 50, items: items([50, 50, 50]), proTease: 'Your insights', proTeaseLocked: locked, onInsightsPress: () => opened++ });
  const link = (tree) => nodes(tree).find((n) => n.type === 'Pressable' && n.props.accessibilityLabel?.startsWith('Your insights'));
  const locked = link(render(true));
  assert.equal(locked.props.accessibilityLabel, 'Your insights');
  assert.ok(!nodes(locked).some((n) => n.type === 'Feather' && n.props.name === 'lock'));
  locked.props.onPress(); assert.equal(opened, 1);
  const open = link(render(false));
  assert.ok(!nodes(open).some((n) => n.type === 'Feather' && n.props.name === 'lock'));
  open.props.onPress(); assert.equal(opened, 2);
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
  '../ui/MessageModal': { __esModule: true, default: 'MessageModal' },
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
  const cached = HealthSnapshotCard({ rows:[row()], todayDate:'2026-12-13', error:'Refresh failed', onSeeAll(){} });
  assert.equal(nodes(cached).find(n=>n.type==='MessageModal').props.message,'Refresh failed');
  assert.ok(!texts(cached).includes('Refresh failed'));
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

test('score participation hides only absent values and preserves legacy and recorded zeros', () => {
  const { availableScores } = load('lib/dashboard.utils.ts', { './calendarWeek': {} });
  const row = { total_score: 0, mind_score: 0, body_score: 0, bond_score: 0, weakest_pillar: 'mind' };
  assert.equal(availableScores(row).total_score, 0);
  const empty = { ...row, mind_has_data: false, body_has_data: false, bond_has_data: false };
  assert.equal(availableScores(empty).total_score, null);
  assert.equal(availableScores(empty).weakest_pillar, null);
  assert.equal(availableScores({
    ...empty, body_has_data: true
  }).weakest_pillar, null);

  assert.equal(availableScores({
    ...empty, body_has_data: true, weakest_pillar: 'body'
  }).weakest_pillar, 'body');

  assert.equal(availableScores(row).weakest_pillar, 'mind');

  const partial = availableScores({ ...empty, body_has_data: true });
  assert.deepEqual([partial.total_score, partial.mind_score, partial.body_score, partial.bond_score], [0, null, 0, null]);
});

function sectionHarness() {
  const utils = load('lib/dashboard.utils.ts', { './calendarWeek': {} });
  const Heading = load('components/dashboard/DashboardSectionHeading.tsx', {
    react: reactMock, 'react-native': { Text: 'Text', View: 'View' },
    '../../lib/dashboard.utils': utils,
    './TodayScoreRings': { __esModule: true, default: TodayScoreRings },
  }).default;
  const render = (highlight, data, signedIn = true, props = {}) => Heading({ title: 'Section', subtitle: '', data, highlight, signedIn, ...props });
  return { render };
}
const tracks = tree => nodes(tree).filter(n => n.type === 'Circle' && !n.props.strokeLinecap);

test('Dashboard section summaries preserve zero, missing scores, server version and unavailable state', () => {
  const { render } = sectionHarness();
  const data = { totalScore: 0, mindScore: 0, bodyScore: null, bondScore: 0,
    scoreModelVersion: V4, scoreError: null, baselineAvailable: false };
  assert.ok(texts(render(undefined, data)).includes('0'));
  assert.ok(texts(render('mind', data)).includes('0'));
  assert.equal(arcs(render('mind', { ...data, mindScore: 95 }))[0].props.strokeDashoffset, 0);
  const missing = render('body', data);
  assert.equal(tracks(missing).length, 3);
  assert.equal(arcs(missing).length, 0);
  assert.ok(texts(missing).includes('No score'));
  const selected = nodes(missing).find(n => n.props.style?.backgroundColor === theme.colors.oliveTint);
  assert.deepEqual(texts(selected), ['Body', 'No score']);
  const failed = render('bond', { ...data, bondScore: 70, scoreError: 'Failed' });
  assert.equal(arcs(failed).length, 0);
  assert.ok(texts(failed).includes('Unavailable'));
  assert.doesNotMatch(texts(failed).join(' '), /70|Building first/);
});

test('each tab matches Today and highlights only its own arc and row', () => {
  const { render } = sectionHarness();
  const data = { totalScore: 72, mindScore: 77.6, bodyScore: 71, bondScore: 69,
    mindWeekChange: 6, bodyWeekChange: -4, bondWeekChange: 0, baselineAvailable: true };
  const today = texts(TodayScoreRings({ score: 72, items: items([78, 71, 69], [6, -4, 0]) }));
  for (const [label, value, trend] of [['Mind', '78', 'up 6'], ['Body', '71', 'down 4'], ['Bond', '69', 'steady']]) {
    const key = label.toLowerCase();
    const tree = render(key, data);
    assert.equal(tracks(tree).length, 3);
    assert.deepEqual(arcs(tree).map(a => a.props.stroke), Object.values(theme.pillarColors));
    for (const arc of arcs(tree)) {
      assert.equal(arc.props.strokeOpacity, arc.props.stroke === theme.pillarColors[key] ? 1 : 0.4);
    }
    const rows = nodes(tree).filter(n => n.props.style?.opacity != null);
    assert.equal(rows.length, 3);
    assert.deepEqual(rows.map(row => texts(row)[1]), ['78', '71', '69']);
    const active = rows.filter(row => row.props.style.backgroundColor === theme.colors.oliveTint);
    assert.equal(active.length, 1);
    assert.deepEqual(texts(active[0]), [label, value, trend]);
    for (const row of rows) assert.equal(row.props.style.opacity, row === active[0] ? 1 : 0.4);
    assert.ok(today.includes(value + '%') && texts(tree).includes('72'));
    const firstWeek = texts(render(key, { ...data, baselineAvailable: false }));
    assert.ok(firstWeek.includes(value) && firstWeek.includes('Building first 7 day trend'));
    assert.doesNotMatch(firstWeek.join(' '), /pts|↑|↓|→|up |down |steady/);
  }
});

test('Community keeps all arcs and rows equally bright around the overall score', () => {
  const { render } = sectionHarness();
  const data = { totalScore: 73, mindScore: 78, bodyScore: 71, bondScore: 69, baselineAvailable: true };
  const tree = render(undefined, data);
  assert.equal(tracks(tree).length, 3);
  assert.deepEqual(arcs(tree).map(a => a.props.strokeOpacity), [1, 1, 1]);
  assert.equal(tracks(tree)[0].props.r, tracks(render('mind', data))[0].props.r);
  assert.ok(texts(tree).includes('73'));
  const rows = nodes(tree).filter(n => n.props.style?.opacity != null);
  assert.deepEqual(rows.map(texts), [['Mind', '78'], ['Body', '71'], ['Bond', '69']]);
  assert.ok(rows.every(n => n.props.style.opacity === 1 && !n.props.style.backgroundColor));
  const missing = render(undefined, { ...data, totalScore: null });
  assert.ok(texts(missing).includes('Not scored yet'));
  assert.equal(arcs(missing).length, 3);
});

test('Bond offers a separate report button inside the card without making the rings tappable', () => {
  let taps = 0;
  const { render } = sectionHarness();
  const tree = render('bond', { totalScore: 50 }, true, { onViewReport: () => taps++ });
  const card = nodes(tree).find(n => n.props.className?.includes('bg-surface'));
  assert.ok(card && !card.props.accessible && !card.props.onPress);
  assert.equal(tracks(card).length, 3);
  const buttons = nodes(tree).filter(n => n.props.onPress);
  assert.equal(buttons.length, 1);
  assert.equal(card.props.children.at(-1), buttons[0]);
  assert.match(buttons[0].props.className, /\bself-center\b/);
  assert.equal(buttons[0].props.accessibilityRole, 'button');
  assert.deepEqual(texts(buttons[0]), ['View your report']);
  const chevrons = nodes(tree).filter(n => n.props.name === 'chevron-right');
  assert.equal(chevrons.length, 1);
  assert.ok(nodes(buttons[0]).includes(chevrons[0]));
  assert.equal(tracks(buttons[0]).length, 0);
  buttons[0].props.onPress();
  assert.equal(taps, 1);
});

test('Community presence sits beside the title outside the score card', () => {
  const titleRight = react.createElement('Text', {}, '1 member online');
  const tree = sectionHarness().render(undefined, {}, true, { titleRight });
  const row = nodes(tree).find(n => n.props.children?.includes(titleRight));
  assert.ok(row?.props.className.includes('flex-row'));
  assert.equal(row.props.children[0].props.accessibilityRole, 'header');
  assert.equal(tracks(row).length, 0);
  assert.match(read('screens/CommunityScreen.tsx'), /titleRight=\{hasUser \? \([\s\S]*?ml-auto[\s\S]*?'member' : 'members'\} online/);
});

test('member tab rings are read-only without navigation cues, guests keep their hero', () => {
  const { render } = sectionHarness();
  for (const key of ['mind', 'body', 'bond', undefined]) {
    for (const isPro of [false, true]) {
      const tree = render(key, { totalScore: 50, isPro });
      assert.equal(tracks(tree).length, 3);
      assert.equal(nodes(tree).some(n => n.type === 'Pressable' || n.props.onPress ||
        n.props.accessibilityRole === 'button' || n.props.name === 'chevron-right'), false);
      const card = nodes(tree).find(n => n.props.accessibilityLabel?.includes('Dad Health Score: 50'));
      assert.ok(card?.props.accessible);
      assert.doesNotMatch(card.props.accessibilityLabel, /open score details/i);
    }
  }
  const guest = render('mind', null, false);
  assert.equal(tracks(guest).length, 3);
  assert.equal(nodes(guest).some(n => n.props.onPress), false);
  const offline = render('mind', null);
  assert.equal(tracks(offline).length, 3);
  assert.ok(texts(offline).includes('Unavailable'));
  assert.equal(nodes(offline).some(n => n.props.onPress || n.props.name === 'chevron-right'), false);
  assert.match(read('screens/DashboardScreen.tsx'), /requestedCheckIn \|\| openScoreDetail\) setActiveSection\('HOME'\)/);
});

function guestScreen(name, os = 'android') {
  const state = [], routes = [];
  let cursor = 0;
  const runtime = { ...react,
    useState(initial) {
      const slot = cursor++;
      return [state[slot] ?? initial, value => { state[slot] = value; }];
    },
    createElement(type, props, ...children) {
      if (typeof type === 'function') return type({ ...props, children: children.length === 1 ? children[0] : children });
      return { type, props: { ...props, children } };
    },
  };
  const component = value => ({ __esModule: true, default: value });
  const kit = {
    react: { ...runtime, default: runtime },
    'react-native': { Platform: { OS: os }, View: 'View', Text: 'Text', Pressable: 'Pressable', Image: 'Image',
      ScrollView: 'Scroll', Modal: 'Modal', useWindowDimensions: () => ({ width: 320, fontScale: 1 }) },
    '@react-navigation/native': { useNavigation: () => ({ navigate: (...args) => routes.push(args) }) },
    '../ui/PillButton': component('Button'),
  };
  const shared = { ...kit, '../../theme': theme, '../theme': theme, '@expo/vector-icons': { Feather: 'Icon', MaterialCommunityIcons: 'Material' },
    '../ui/ButtonLoadingLine': component('Loading'), './ui/PillButton': component('Button'), './LimeButton': component('Lime') };
  const page = load('components/guest/GuestPage.tsx', {
    ...kit, 'react-native-safe-area-context': { SafeAreaView: 'Safe' },
    '../../navigation/tabBarLayout': { useTabBarClearance: () => 90 },
    '../CrisisSupportSheet': component('Support'),
    '../BrandWordmark': component('Logo'),
    '../../assets/02. DAD HEALTH LOGO_COLOR_Dark BG.png': 'wordmark',
    '../../assets/DH LOGO_LimeWhite_DarkBG.png': 'badge',
  });
  const circleIds = [];
  const CircleCard = load('components/mockup/CircleCard.tsx', shared).default;
  const Screen = load(name === 'Today' ? 'screens/HomeScreen.tsx' : 'screens/guest/Guest' + name + '.tsx', {
    ...kit, '../theme': theme, '../../theme': theme, '@expo/vector-icons': { Feather: 'Icon' },
    'react-native-svg': { ...component('Svg'), Circle: 'Circle' },
    '../components/guest/GuestPage': page, '../../components/guest/GuestPage': page,
    '../components/ui/PillButton': component('Button'), '../../components/ui/PillButton': component('Button'),
    '../components/ui/ScoreRings': component(ScoreRings),
    '../components/ui/Surface': load('components/ui/Surface.tsx', kit),
    '../../components/ui/Surface': load('components/ui/Surface.tsx', kit),
    '../../components/ui/ListRow': load('components/ui/ListRow.tsx', shared),
    '../../components/body/BodyActionCard': load('components/body/BodyActionCard.tsx', shared),
    '../../components/mockup/CircleCard': component(props => CircleCard({
      ...props, onOpen: id => { circleIds.push(id); props.onOpen(id); },
    })),
    '../../lib/dashboardIcons': { dashboardIcon: () => 'users' },
    '../../components/mind/MindQuickFixes': component('QuickFixes'),
    '../../components/skeleton/SkeletonCard': component('SkeletonCard'),
    '../../components/ScreenErrorNotice': component('Error'),
  }).default;
  return { routes, circleIds, render(props = {}) { cursor = 0; return nodes(Screen(props)); } };
}
const tapText = (tree, text) => tree.find(n => n.type === 'Pressable' && texts(n).includes(text)).props.onPress();
const modal = tree => tree.find(n => n.type === 'Modal');

test('guest headers use the full wordmark only on Today and preserve Sign in', () => {
  for (const name of ['Today', 'Mind', 'Body', 'Bond', 'Community']) {
    const { render, routes } = guestScreen(name);
    const tree = render({ circles: [] });
    assert.deepEqual(tree.filter(n => n.type === 'Logo').map(n => n.props.source), [name === 'Today' ? 'wordmark' : 'badge']);
    tapText(tree, 'Sign in');
    assert.deepEqual(routes, [['Login']]);
  }
});

test('guest Today labels one example, routes to existing tabs and waits for iOS dismissal before login', () => {
  const { render, routes } = guestScreen('Today', 'ios');
  const home = render();
  assert.equal(home.filter(n => n.type === 'Circle' && n.props.strokeLinecap === 'round').length, 3);
  assert.equal(home.filter(n => n.type === 'Svg').length, 1);
  assert.ok(home.some(n => n.type === 'Text' && texts(n).includes('Example')));
  assert.ok(home.some(n => n.props.accessibilityLabel === 'Example score, 72'));
  assert.ok(home.some(n => n.type === 'Text' && texts(n).includes('72')));
  const progress = home.filter(n => n.type === 'Circle' && n.props.strokeLinecap === 'round');
  assert.deepEqual(progress.map(n => n.props.stroke), Object.values(theme.pillarColors));
  assert.ok(progress.every(n => n.props.strokeDashoffset > 0 && n.props.strokeDashoffset < 2 * Math.PI * n.props.r));
  for (const label of ['Sign in', 'I already have an account', 'Mind', 'Body', 'Bond']) tapText(home, label);
  assert.deepEqual(routes.splice(0), [['Login'], ['Login'], ['Mind'], ['Fit'], ['Bond']]);
  home.find(n => n.props.label === 'Start free trial').props.onPress();
  assert.ok(modal(render()).props.visible);
  render().find(n => n.props.label === 'Continue to sign up').props.onPress();
  assert.equal(routes.length, 0);
  assert.equal(modal(render()).props.visible, false);
  modal(render()).props.onDismiss();
  assert.deepEqual(structuredClone(routes), [['Login', { mode: 'signup' }]]);
  assert.ok(!modal(render()));
});

test('both urgent help buttons open and close crisis support without an account', () => {
  for (const name of ['Today', 'Mind']) {
    const { render, routes } = guestScreen(name);
    tapText(render(), name === 'Mind' ? 'Get help now' : 'Need urgent help? Get support now');
    render().find(n => n.type === 'Support').props.onClose();
    assert.ok(!render().some(n => n.type === 'Support'));
    assert.deepEqual(routes, []);
  }
});

test('guest tabs omit tier promotions while account prompts still dismiss and route to login', () => {
  const obsolete = /\bpro\b|free (?:account|workout|recipe|this week|to join)|unlock|upgrade|blurred preview/i;
  for (const name of ['Today', 'Mind', 'Body', 'Bond', 'Community']) {
    const { render, routes } = guestScreen(name);
    const tree = render({ circles: [] });
    assert.doesNotMatch(JSON.stringify(tree), obsolete);
    if (name === 'Mind' || name === 'Body') {
      assert.ok(!tree.some(n => n.type === 'Image' || n.type === 'Illustration'));
    }
    assert.deepEqual(routes, []);
  }
  for (const label of ['Dad Days', 'Bond Milestones']) {
    const { render, routes } = guestScreen('Bond');
    tapText(render(), label);
    assert.ok(modal(render()).props.visible);
    assert.doesNotMatch(JSON.stringify(render()), obsolete);
    modal(render()).props.onRequestClose();
    assert.ok(!modal(render()));
    assert.deepEqual(routes, []);
    tapText(render(), label);
    tapText(render(), 'I already have an account');
    assert.deepEqual(routes, [['Login']]);
    assert.ok(!modal(render()));
  }
});

test('guest tools route calculator and account actions to sign-in and keep Quick Fixes available', () => {
  for (const name of ['Body', 'Mind', 'Bond']) {
    const { render, routes } = guestScreen(name);
    const tree = render();
    if (name === 'Body') {
      tapText(tree, 'Weekly workout');
      tapText(tree, 'Calorie calculator');
    }
    if (name === 'Bond') {
      tapText(tree, 'Sign in to start');
      tapText(tree, 'Cook Together');
    }
    if (name === 'Mind') {
      tapText(tree, 'Sign in to start reset');
      assert.ok(tree.some(n => n.type === 'QuickFixes' && n.props.rings));
      tree.find(n => n.props.accessibilityLabel === 'Sign in to journal').props.onPress();
    }
    assert.deepEqual(routes, [['Login'], ['Login']]);
    if (name === 'Bond') {
      for (const label of ['Dad Days', 'Bond Milestones']) {
        tapText(tree, label);
        assert.ok(modal(render()).props.visible);
        assert.doesNotMatch(JSON.stringify(render()), /session complete|session saved/i);
        tapText(render(), 'Not now');
      }
    }
  }
});

test('guest circles show returned data, require sign-in to open and handle loading and failure', () => {
  const { render, routes, circleIds } = guestScreen('Community');
  const circles = [1, 2, 3, 4].map(id => ({ id: String(id), name: 'Circle ' + id, visibility: 'public', members_count: 87654 }));
  const tree = render({ circles });
  assert.doesNotMatch(JSON.stringify(tree), /87654|weekly question|trending/i);
  assert.ok(!tree.some(n => n.type === 'Text' && /^(?:0|87654) dads?$/.test(texts(n)[0])));
  for (const circle of circles) tapText(tree, circle.name);
  assert.deepEqual(circleIds, circles.map(circle => circle.id));
  assert.deepEqual(routes, circles.map(() => ['Login']));
  tapText(render({ circles: [{ ...circles[0], visibility: 'private' }] }), circles[0].name);
  assert.equal(routes.length, circles.length + 1);
  assert.deepEqual(routes.at(-1), ['Login']);
  assert.equal(render({ circles: [], loading: true }).filter(n => n.type === 'SkeletonCard').length, 4);
  assert.ok(!render({ circles: [], offline: true, error: 'failed' }).some(n => n.type === 'Error'));
  assert.ok(render({ circles: [], offline: false, error: 'failed' }).some(n => n.type === 'Error'));
});
