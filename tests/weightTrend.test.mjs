import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { canAccessFeature } from '../lib/proEntitlementAccess.js';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
function load(path, mocks = {}) {
  const js = ts.transpileModule(read(path), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React,
  }}).outputText;
  const exports = {};
  Function('exports', 'require', js)(exports, name => {
    assert.ok(name in mocks, name);
    return mocks[name];
  });
  return exports;
}
const dates = load('lib/checkInCalendar.ts');
const units = load('lib/weightUnits.ts');
const calendar = { timezone: 'UTC', changes: [] };
const today = dates.checkInDate(calendar);
const shiftDateKey = (key,n) => new Date(Date.parse(key) + n * 86400000).toISOString().slice(0,10);
const tick = () => new Promise(resolve => setImmediate(resolve));
const component = name => ({ __esModule: true, default: name });
const row = (kg,offset = 0) => ({ id: String(offset), user_id: 'a', weight_kg: kg,
  logged_at: shiftDateKey(today,offset) + 'T00:00:00Z' });

function nodesOfType(node, type) {
  if (Array.isArray(node)) {
    return node.flatMap(child => nodesOfType(child, type));
  }
  if (!node || typeof node !== 'object') return [];
  return [
    ...(node.type === type ? [node] : []),
    ...nodesOfType(node.children ?? [], type),
  ];
}

function near(actual, expected) {
  assert.ok(
    Number.isFinite(actual) &&
    Math.abs(actual - expected) < 0.000001,
    'Expected ' + expected + ', received ' + actual,
  );
}

function harness() {
  const events = load('lib/healthDataChanges.ts');
  const state = { reads: [], unit: 'kg', rows: [], offline: false };
  let cursor = 0;
  const slots = [], effects = [];
  const same = (a,b) => a && b && a.length === b.length && a.every((v,i) => v === b[i]);
  const react = {
    createElement(type, props, ...children) {
      return typeof type === 'function' ? type({ ...props, children }) : { type, props, children };
    },
    useRef(value) { return slots[cursor++] ??= { current: value }; },
    useState(value) { const i = cursor++; if (!(i in slots)) slots[i] = value;
      return [slots[i], v => { slots[i] = typeof v === 'function' ? v(slots[i]) : v; }]; },
    useCallback(fn,deps) { const i = cursor++; if (!same(slots[i]?.deps,deps)) slots[i] = { fn,deps }; return slots[i].fn; },
    useEffect(fn,deps) { const i = cursor++; if (!same(effects[i]?.deps,deps)) {
      effects[i]?.cleanup?.(); effects[i] = { deps, cleanup: fn() };
    }},
  };
  react.default = react;
  const logs = { WEIGHT_TREND_LIMIT: 100, readRecentWeights: async (owner,since) => {
    state.reads.push({owner,since});
    if (state.fail) throw Error('read failed');
    return state.rows;
  }};
  const hook = load('hooks/useWeightSummary.ts', { react, '../lib/weightLogs': logs,
    '../lib/healthDataChanges': events, '../lib/weightUnits': units,
    '../lib/weightPreferences': { readWeightUnit: async () => state.unit },
    '../contexts/NetworkContext': { useNetworkStatus: () => ({ isOffline: state.offline }) },
  });
  const Card = load('components/body/WeightTrendCard.tsx', {
    react, 'react-native': { Text: 'Text', View: 'View', Pressable: 'Pressable' },
    'react-native-svg': { ...component('Svg'), Circle: 'Circle', Line: 'Line', Polyline: 'Polyline', Text: 'SvgText' },
    './BodyProLockedCard': component('Locked'),
    '../dashboard/ProBadge': component('Badge'), '../dashboard/SectionHeader': component('Header'),
    '../skeleton/SkeletonBlock': component('Loading'), '../ui/Surface': component('Surface'),
    '../../hooks/useWeightSummary': hook, '../../lib/checkInCalendar': dates,
    '../../lib/manualActivities': { shiftDateKey }, '../../lib/weightLogs': logs, '../../lib/weightUnits': units,
  }).default;
  const body = read('screens/FitnessScreen.tsx');
  const entry = body.slice(body.indexOf('{user && trendsAccess !== null ? ('),body.indexOf('<FadeInView delay={110}>')).trim();
  const render = Function('React','WeightTrendCard','user','trendsAccess','data','refreshing','navigation','navigateToProSubscription',
    ts.transpileModule('return (' + entry.slice(1,-1) + ');',{ compilerOptions:{jsx:ts.JsxEmit.React} }).outputText);
  state.render = (pro = true,trial = false,id = 'a',pulling = false) => {
    cursor = 0;
    return render(react,Card,id && {id},canAccessFeature('trends',pro,trial),{checkInCalendar:calendar},pulling,{},(...args) => state.upgrade = args);
  };
  state.summary = owner => { cursor = 0; return hook.useWeightSummary(owner); };
  state.notify = events.notifyHealthDataChanged;
  state.unmount = () => effects.forEach(effect => effect?.cleanup?.());
  return state;
}

test('Guest, unknown and denied access hide weight history without reads', () => {
  const h = harness();
  assert.equal(h.render(true,false,null),null);
  assert.equal(h.render(null),null);
  assert.equal(h.render(false),null);
  assert.equal(h.reads.length,0);
});

test('Fitness offers membership for denied trends and waits for a tap', () => {
  const body = read('screens/FitnessScreen.tsx');
  const start = body.indexOf('{standalone && hasUser && (aiWorkoutAccess');
  const end = body.indexOf(') : null}',start);
  assert.ok(start >= 0 && end > start);

  const jsx = body.slice(start+1,end+8);
  const js = ts.transpileModule('return ('+jsx+');',{
    compilerOptions:{jsx:ts.JsxEmit.React}
  }).outputText;

  const render = Function(
    'React','Pressable','Text','navigation','standalone','hasUser',
    'aiWorkoutAccess','mealPlannerAccess','libraryDecision','trendsAccess',js
  );

  const calls = [];
  const view = (access, user=true) => render(
    {createElement:(type,props,...children)=>({type,props,children})},
    'Pressable','Text',
    {navigate:(...args)=>calls.push(args)},
    true,user,true,true,true,access
  );

  assert.equal(view(false,false),null);
  assert.equal(view(null),null);
  assert.equal(view(true),null);

  const button = view(false);
  assert.equal(button.type,'Pressable');
  assert.equal(calls.length,0);

  button.props.onPress();
  assert.deepEqual(calls,[['ProSubscription',{source:'fitness_membership'}]]);
});

test('Pro and trial use genuine account days, oldest first, without filling gaps or inventing single-point trends', async () => {
  for (const pro of [true,false]) {
    const h = harness();
    const view = () => JSON.stringify(h.render(pro,!pro));
    assert.match(view(),/Loading/); await tick(); assert.match(view(),/No weights/);
    h.rows = [row(80)]; h.notify('a'); await tick();
    assert.match(view(),/80.0 kg/);
    const single = nodesOfType(h.render(pro,!pro), 'Circle');
    assert.equal(single.length, 1);
    near(single[0].props.cx, 302);
    near(single[0].props.cy, 142 - (2 / 6) * 130);
    assert.doesNotMatch(view(),/Polyline/);
    h.rows = [row(80),row(null,-1),row(79,-29),row(78,-30)];
    h.notify('a'); await tick();
    const history = h.render(pro,!pro);
    const dots = nodesOfType(history, 'Circle');
    assert.equal(dots.length, 2);
    assert.deepEqual(dots.map(dot => dot.props.key), ['-29', '0']);
    near(dots[0].props.cx, 42 + 260 / 30);
    near(dots[1].props.cx, 302);
    assert.ok(dots[0].props.cy > dots[1].props.cy);
    const lines = nodesOfType(history, 'Polyline');
    assert.equal(lines.length, 1);
    assert.equal(lines[0].props.points,
      dots.map(dot => dot.props.cx + ',' + dot.props.cy).join(' '));
    assert.equal(h.reads[0].since,shiftDateKey(today,-30) + 'T00:00:00Z');
    h.unit = 'lb'; h.notify('a'); await tick(); assert.match(view(),/176.4 lb/);
    h.unit = 'st'; h.notify('a'); await tick(); assert.match(view(),/12 st 8.4 lb/);
    h.fail = true; h.notify('a'); await tick(); assert.match(view(),/previously loaded/);
    h.offline = true; assert.match(view(),/12 st 8.4 lb/);
  }
});

test('flat weights stay level and arrows select dated readings without refetching', async () => {
  const h = harness();
  h.rows = [row(80), row(80,-3)];
  h.render(); await tick();
  const buttons = node => node?.type === 'Pressable' ? [node]
    : (Array.isArray(node) ? node : node?.children ?? []).flatMap(buttons);
  const chart = h.render();
  const dots = nodesOfType(chart, 'Circle');
  assert.equal(dots.length, 2);
  near(dots[0].props.cx, 276);
  near(dots[1].props.cx, 302);
  near(dots[0].props.cy, dots[1].props.cy);
  near(dots[0].props.cy, 142 - (2 / 6) * 130);
  const lines = nodesOfType(chart, 'Polyline');
  assert.equal(lines.length, 1);
  assert.equal(lines[0].props.points,
    dots.map(dot => dot.props.cx + ',' + dot.props.cy).join(' '));
  assert.equal(buttons(chart)[1].props.disabled,true);
  buttons(chart)[0].props.onPress();
  const earlier = h.render();
  assert.equal(buttons(earlier)[0].props.disabled,true);
  const earlierDate = new Date(
    shiftDateKey(today,-3) + 'T00:00:00Z'
  ).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', timeZone: 'UTC',
  });
  const earlierDetails = nodesOfType(earlier, 'Text')
    .map(node => node.children.flat().join(''));
  assert.ok(earlierDetails.includes(earlierDate));
  assert.ok(earlierDetails.includes('80.0 kg'));
  assert.ok(!earlierDetails.some(text => text.includes('Latest')));
  assert.equal(buttons(earlier)[1].props.disabled,false);
  buttons(earlier)[1].props.onPress();
  const latest = h.render();
  const latestDate = new Date(
    today + 'T00:00:00Z'
  ).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', timeZone: 'UTC',
  });
  const latestDetails = nodesOfType(latest, 'Text')
    .map(node => node.children.flat().join(''));
  assert.ok(latestDetails.includes(latestDate + ' · Latest'));
  assert.equal(buttons(latest)[1].props.disabled,true);
  assert.equal(buttons(latest)[0].props.disabled,false);
  assert.equal(h.reads.length,1);
});

test('owner changes, late reads, downgrade and pull refresh isolate history', async () => {
  const h = harness();
  let resolve;
  h.rows = new Promise(done => resolve = done);
  h.render(); h.rows = []; h.render(true,false,'b'); resolve([row(80)]); await tick();
  assert.doesNotMatch(JSON.stringify(h.render(true,false,'b')),/80.0 kg/);
  h.render(true,false,'b',true); h.notify('a'); h.notify('b'); h.notify('b');
  assert.equal(h.reads.length,2);
  h.render(true,false,'b'); assert.equal(h.reads.length,3);
  h.unmount(); h.notify('b'); assert.equal(h.reads.length,3);
  assert.equal(h.render(false,false,'b'),null);
  assert.equal(h.reads.length,3);
});

test('summary stays limited to two and owner notifications refresh creates, edits, imports, deletes and units', async () => {
  const h = harness(); h.summary('a'); await tick();
  for (const kg of [80,81,82,null]) {
    h.rows = kg ? [row(kg)] : [];
    h.notify('a'); await tick();
    assert.equal(h.summary('a').weightDisplay,kg ? kg.toFixed(1) + ' kg' : null);
  }
  assert.ok(h.reads.every(r => r.since === undefined));
});

test('history query scopes active rows, dates and deterministic tie breaks without widening summary', async () => {
  const calls = [], query = {};
  for (const key of ['from','select','eq','is','gte','lte','order','limit']) query[key] = (...args) => { calls.push([key,...args]); return query; };
  const api = load('lib/weightLogs.ts', { './supabase': { supabase: query }, './healthTransport': {},
    './checkInCalendar': dates, './manualActivities': { shiftDateKey } });
  await api.readRecentWeights('a'); assert.deepEqual(calls.at(-1),['limit',2]); calls.length = 0;
  await api.readRecentWeights('a','2026-01-01');
  assert.deepEqual(calls.slice(2,5),[['eq','user_id','a'],['is','deleted_at',null],['gte','logged_at','2026-01-01']]);
  assert.deepEqual(calls.filter(c => c[0] === 'order').map(c => c[1]),['logged_at','created_at','id']);
  assert.equal(calls.at(-1)[1],101);
});

test('Health Overview keeps separate free Steps and Weight routes and the imported workout list', () => {
  const routes = [];
  const react = { createElement: (type, props, ...children) => typeof type === 'function'
    ? type({ ...props, children }) : { type, props, children } };
  const Screen = load('screens/subscreens/DailyHealthDataScreen.tsx', {
    react: component(react), 'react-native': { View: 'View', Text: 'Text', RefreshControl: 'Refresh' },
    '@expo/vector-icons': { Feather: 'Icon', MaterialCommunityIcons: 'Icon' },
    '@react-navigation/native': { useNavigation: () => ({ navigate: route => routes.push(route) }) },
    '../../components/DailyHealthBreakdown': { ...component('Breakdown'), dayLabel: d => d, formatSleepDuration: () => '7h' },
    '../../components/ui/PillButton': component('Button'), '../../components/InlineFormError': component('Error'),
    '../../components/ui/StackHeader': component('Header'), '../../components/ui/StackScreen': component('Screen'),
    '../../components/ui/Surface': component('Surface'), '../../theme': { colors: {} },
    '../../contexts/AuthContext': { useAuth: () => ({ user: { id: 'a' } }) },
    '../../hooks/useDailyHealthBreakdown': { useDailyHealthBreakdown: () => ({
      rows: [{ activity_date: today, steps: 100, effective_minutes: 30, sleep_hours: 7 }],
    }) },
    '../../hooks/useWeightSummary': { useWeightSummary: () => ({ known: true }) },
  }).default;
  const tree = Screen();
  const text = JSON.stringify(tree);
  const positions = ['Log / Edit Steps','Log / Edit Weight','Exercise','Sleep','Breakdown'].map(label => text.indexOf(label));
  assert.ok(positions.every((p,i) => p >= 0 && (!i || positions[i-1] < p)));
  function visit(n) {
    if (Array.isArray(n)) return n.forEach(visit);
    if (!n || typeof n !== 'object') return;
    if (n.type === 'Button') n.props.onPress();
    if (n.type === 'Breakdown') n.props.onImportedWorkoutsPress();
    visit(n.children);
  }
  visit(tree);
  assert.deepEqual(routes,['ManualSteps','ManualWeight','ImportedWorkouts']);
  assert.doesNotMatch(read('screens/FitnessScreen.tsx'), /label: 'WEIGHT'/);
});

test('confirmed writes notify before optional native sync, including disconnected and denied permissions', async () => {
  const screen = read('screens/subscreens/ManualWeightScreen.tsx');
  const code = screen.slice(screen.indexOf('async function syncSavedWeight'),screen.indexOf('type PendingCreate'));
  const js = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  for (const denied of [false,true]) {
    const calls = [];
    const sync = Function('markDashboardStale','notifyHealthDataChanged','Platform','syncAppleWeightAfterWrite',
      js + 'return syncSavedWeight;')(() => {},owner => calls.push(owner),{OS:'ios'},async () => {
        calls.push('native'); if (denied) throw Error('denied'); return null;
      });
    assert.equal(await sync('a'),!denied);
    assert.deepEqual(calls,['a','native']);
  }
  assert.match(screen,/latest.source === 'manual' [ ?]*\(/);
  assert.match(screen,/Imported measurements are read-only/);
  assert.doesNotMatch(screen,/useEntitlement/);
  for (const path of ['lib/appleHealth.ts','lib/healthConnect.ts','screens/subscreens/WeightUnitScreen.tsx']) {
    assert.match(read(path),/notifyHealthDataChanged\(userId\)/);
  }
});
