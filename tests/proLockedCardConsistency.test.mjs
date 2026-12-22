import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const read = path =>
  readFile(new URL('../' + path, import.meta.url), 'utf8');

test('Body locked cards forward their decorative preview and visible Unlock action', async () => {
  const card = await read('components/body/BodyProLockedCard.tsx');

  assert.match(card, /preview=\{preview\}/);
  assert.match(card, /previewLabel=\{previewLabel\}/);
  assert.match(card, /buttonLabel=\{buttonLabel\}/);
  assert.match(card, /onUnlock=\{onUnlock\}/);
  assert.doesNotMatch(card, /<BodyActionCard/);
});

test('Body locked cards preserve guest analytics suppression', async () => {
  const card = await read('components/body/BodyProLockedCard.tsx');

  assert.match(card, /trackLockView\?: boolean/);
  assert.match(card, /trackLockView\s*=\s*true/);
  assert.match(card, /if\s*\(!trackLockView\s*\|\|\s*viewed\.current\)\s*return/);
});

test('AI Workout and Meal Planner retain their existing decorative assets', async () => {
  const screen = await read('screens/FitnessScreen.tsx');

  assert.match(screen, /body-ai-workout-blurred-preview\.png/);
  assert.match(screen, /body-meal-planner-blurred-preview\.png/);
  assert.match(screen, /buttonLabel="Unlock AI workouts/);
  assert.match(screen, /buttonLabel="Unlock meal planner/);
  assert.match(screen, /trackLockView=\{false\}/);
});

const body = await read('screens/FitnessScreen.tsx');
const mind = await read('screens/MindScreen.tsx');

test('Training Plans stays under the Free standalone gate with the original workout library upgrade', () => {
  const start = body.indexOf('{standalone && workoutLibraryAccess === false ? (');
  const end = body.indexOf('<FadeInView delay={240}>', start);
  assert.ok(start >= 0 && end > start);
  const lock = body.slice(start, end);
  assert.match(lock, /<BodyProLockedCard[\s\S]*?previewKind="training"/);
  assert.match(lock, /buttonLabel=\{PRO_LOCKS.trainingPlans.cta\}/);
  assert.match(lock, /source="workout_library"\s+feature="workout_library"\s+userId=\{user\?\.id\}/);
  assert.match(lock, /onUnlock=\{\(\) => navigateToProSubscription\(navigation, 'workout_library', 'Workout library', user\?\.id, 'lock'\)\}/);
});

test('Mood Trend keeps free weekly chart, verified correlation, and existing trends upgrade', () => {
  const weekly = mind.indexOf('<MoodWeekCard');
  const correlation = mind.indexOf('{trendsAccess === true ? (', weekly);
  const locked = mind.indexOf(') : trendsAccess === false ? (', correlation);
  const end = mind.indexOf(') : null}', locked);
  assert.ok(weekly >= 0 && correlation > weekly && locked > correlation && end > locked);
  assert.match(mind.slice(weekly, correlation), /values=\{moodWeek\}/);
  assert.match(mind.slice(correlation, locked), /sleepInsights.pattern/);
  const card = mind.slice(locked, end);
  assert.match(card, /<ProFeatureLockedCard[\s\S]*previewKind="mood"/);
  assert.match(card, /buttonLabel="Unlock mood trends"/);
  assert.match(card, /onUnlock=\{openMoodTrends\}/);
  assert.match(mind, /const openMoodTrends = \(\) => navigateToProSubscription\(navigation, 'trends', 'Mood trends', user\?\.id, 'lock'\)/);
  assert.doesNotMatch(card, /moodWeek|sleepInsights|moodSummary/);
});

function renderModule(source, mocks) {
  const exports = {};
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    esModuleInterop: false, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React,
  } });
  Function('exports', 'require', outputText)(exports, key => {
    assert.ok(key in mocks, key);
    return mocks[key];
  });
  return exports.default;
}

test('shared Pro locks render static filtered illustrations and preserve tracking and Unlock', async () => {
  const events = [];
  const react = { createElement(type, props, ...children) {
    return typeof type === 'function' ? type({ ...props, children }) : { type, props, children };
  }, useEffect: fn => fn(), useRef: current => ({ current }) };
  const kit = { react: { default: react, ...react }, 'react-native': { View: 'View', Text: 'Text', Image: 'Image' },
    '@expo/vector-icons': { MaterialCommunityIcons: 'Icon' }, '../theme': { colors: { dark: '#000', lime: '#cf5', text: '#fff', olive: '#895' } } };
  const svg = { default: 'Svg' };
  for (const name of ['Defs','Filter','FeGaussianBlur','G','Rect','Circle','Line','Polyline','Text']) svg[name] = name;
  const Preview = renderModule(await read('components/ProFeatureIllustration.tsx'), { ...kit, 'react-native-svg': svg });
  const Card = renderModule(await read('components/ProFeatureLockedCard.tsx'), { ...kit,
    './ProFeatureIllustration': { default: Preview }, './ui/PillButton': { default: 'Button' }, './LimeButton': { default: 'Legacy' } });
  const Body = renderModule(await read('components/body/BodyProLockedCard.tsx'), { ...kit,
    '../ProFeatureLockedCard': { default: Card }, '../../lib/analytics': { trackEvent: (...args) => events.push(args) } });
  const flatten = node => Array.isArray(node) ? node.flatMap(flatten) :
    node?.type ? [node, ...flatten(node.children)] : [];
  for (const [kind, shape] of [['weight','Polyline'], ['mood','Rect'], ['training','Text']]) {
    let taps = 0;
    const props = { previewKind: kind, buttonLabel: 'Unlock', onUnlock: () => taps++, source: 'test', userId: 'private-id' };
    const tree = kind === 'mood' ? Card(props) : Body(props);
    const nodes = flatten(tree);
    assert.ok(nodes.some(n => n.props?.name === 'crown'));
    const preview = nodes.find(n => n.props?.pointerEvents === 'none');
    assert.ok(preview);
    assert.ok(!JSON.stringify(preview).includes('private-id'));
    const illustration = flatten(preview);
    assert.ok(illustration.some(n => n.type === 'FeGaussianBlur' && n.props.stdDeviation > 0));
    const group = illustration.find(n => n.type === 'G' && n.props?.filter);
    const filter = illustration.find(n => n.type === 'Filter');
    assert.equal(group.props.filter, `url(#${filter.props.id})`);
    assert.ok(flatten(group).some(n => n.type === shape), kind);
    nodes.find(n => n.type === 'Button').props.onPress();
    assert.equal(taps, 1);
  }
  assert.deepEqual(events, Array(2).fill(['lock_viewed', { feature: 'test', source: 'test' }, 'private-id']));
});
