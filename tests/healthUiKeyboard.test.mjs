import { readFileSync as readWebUrlSource } from 'node:fs';
import webUrlTs from 'typescript';
import webUrlVm from 'node:vm';

function loadWebUrlFixture() {
  const exports = {};
  const code = webUrlTs.transpileModule(
    readWebUrlSource(new URL('../lib/webUrl.ts', import.meta.url), 'utf8'),
    { compilerOptions: {
      module: webUrlTs.ModuleKind.CommonJS,
      target: webUrlTs.ScriptTarget.ES2022,
    }}
  ).outputText;

  webUrlVm.runInNewContext(code, {
    exports,
    process: {
      env: {
        EXPO_PUBLIC_WEB_URL: 'https://www.dadhealth.co.uk'
      }
    },
  });

  return exports;
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
function load(file, mocks, globals = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(read(file), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React,
  } }).outputText, { exports, require: name => {if (name === './webUrl' || name === '../lib/webUrl' || name === '../../lib/webUrl') return loadWebUrlFixture();
    assert.ok(name in mocks, name); return mocks[name];
  }, requestAnimationFrame: fn => fn(), ...globals });
  return exports;
}
function renderer() {
  const slots = [], effects = [];
  let cursor = 0;
  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => v === b[i]);
  const react = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    createContext: value => ({ value, Provider: 'Provider' }), useContext: context => context.value,
    forwardRef: fn => fn,
    useRef: value => { const i = cursor++; return slots[i] ??= { current: value }; },
    useState: value => { const i = cursor++; if (!(i in slots)) slots[i] = value;
      return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next; }]; },
    useCallback: (fn, deps) => { const i = cursor++; if (!same(slots[i]?.deps, deps)) slots[i] = { fn, deps }; return slots[i].fn; },
    useEffect: (fn, deps) => { const i = cursor++; if (!same(slots[i]?.deps, deps)) {
      effects.push(() => { slots[i]?.cleanup?.(); slots[i] = { deps, cleanup: fn() }; });
    } },
  };
  return { react, render(fn) { cursor = 0; const tree = fn(); while (effects.length) effects.shift()(); return tree; },
    unmount() { slots.forEach(slot => slot?.cleanup?.()); } };
}
function nodes(tree) {
  if (!tree || typeof tree !== 'object') return [];
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  return [tree, ...nodes(tree.props?.children)];
}
function text(tree) {
  if (typeof tree === 'string' || typeof tree === 'number') return String(tree);
  if (Array.isArray(tree)) return tree.map(text).join(' ');
  return text(tree?.props?.children ?? []);
}
function keyboardHarness(platform = 'android') {
  const r = renderer(), listeners = new Map(), calls = [];
  let top, input = { id: 'input' };
  const rn = { View: 'View', ScrollView: 'ScrollView', Platform: { OS: platform },
    TextInput: { State: { currentlyFocusedInput: () => input } },
    StyleSheet: { flatten: s => s }, Keyboard: {
      metrics: () => top === undefined ? undefined : { screenY: top }, isVisible: () => top !== undefined,
      addListener: (name, fn) => { const set = listeners.get(name) ?? new Set(); set.add(fn); listeners.set(name, set);
        return { remove: () => set.delete(fn) }; },
    } };
  const api = load('components/FormKeyboard.tsx', { react: r.react, 'react-native': rn, nativewind: { cssInterop() {} } });
  return { ...r, api, calls, listeners,
    focus: next => { input = next; },
    emit(name, next) { top = next; for (const fn of listeners.get(name) ?? []) fn({ endCoordinates: { screenY: next } }); },
  };
}
for (const platform of ['android', 'ios']) {
  test(`${platform}: overlap shrinks an overlay, native resize is not counted twice, hide restores layout`, () => {
    const h = keyboardHarness(platform);
    const render = () => h.render(() => h.api.FormKeyboardAvoidingView({ style: { flex: 1, justifyContent: 'flex-end' }, children: 'form' }));
    let tree = render(); let height = 800;
    tree.props.ref.current = { measureInWindow: cb => cb(0, 0, 390, height) };
    h.emit('keyboardDidShow', 500); tree = render();
    let inner = nodes(tree).find(n => n.type === 'View' && n !== tree);
    assert.equal(inner.props.style.marginBottom, 300);
    assert.equal(inner.props.style.justifyContent, 'flex-end');
    height = 500; tree.props.onLayout({}); tree = render();
    inner = nodes(tree).find(n => n.type === 'View' && n !== tree);
    assert.equal(inner.props.style.marginBottom, 0);
    h.emit('keyboardDidHide'); tree = render();
    assert.equal(nodes(tree).find(n => n.type === 'View' && n !== tree).props.style.marginBottom, 0);
    h.unmount(); assert.ok([...h.listeners.values()].every(set => set.size === 0));
  });
}
test('late geometry after keyboard hide cannot restore stale padding', () => {
  const h = keyboardHarness(); let complete;
  const render = () => h.render(() => h.api.FormKeyboardAvoidingView({ style: { flex: 1 } }));
  const tree = render(); tree.props.ref.current = { measureInWindow: cb => { complete = cb; } };
  h.emit('keyboardDidShow', 500); h.emit('keyboardDidHide'); complete(0, 0, 390, 800);
  assert.equal(nodes(render()).find(n => n.type === 'View' && n !== tree && n.props.style.marginBottom !== undefined).props.style.marginBottom, 0);
});
test('form scroll forwards native ref, callbacks and accessibility, reveals changed focus and disables duplicate inset adjustment', () => {
  const h = keyboardHarness(); const ref = { current: null }; let focused = 0;
  const tree = h.render(() => h.api.FormScrollView({ accessibilityLabel: 'Form', automaticallyAdjustKeyboardInsets: true,
    onFocus: () => focused++, keyboardDismissMode: 'on-drag' }, ref));
  const scroll = nodes(tree).find(n => n.type === 'ScrollView');
  const native = { getInnerViewRef: () => ({ contains: input => input.id !== 'other-form' }), scrollResponderScrollNativeHandleToKeyboard: (...args) => h.calls.push(args) };
  scroll.props.ref(native); assert.equal(ref.current, native);
  assert.equal(scroll.props.accessibilityLabel, 'Form');
  assert.equal(scroll.props.automaticallyAdjustKeyboardInsets, false);
  assert.equal(scroll.props.keyboardShouldPersistTaps, 'handled');
  assert.equal(scroll.props.keyboardDismissMode, 'none');
  assert.equal(scroll.props.onTouchEnd, undefined);
  h.emit('keyboardDidShow', 500); h.focus({ id: 'second' }); scroll.props.onFocus({});
  assert.equal(h.calls.at(-1)[0].id, 'second'); assert.equal(focused, 1);
  const count = h.calls.length; h.focus({ id: 'other-form' }); h.emit('keyboardDidShow', 500);
  assert.equal(h.calls.length, count);
  scroll.props.ref(null); assert.equal(ref.current, null); h.unmount();
});
test('horizontal scroll does not create avoidance or scroll the focused vertical input', () => {
  const h = keyboardHarness();
  const tree = h.render(() => h.api.FormScrollView({ horizontal: true }, null));
  assert.equal(tree.type, 'ScrollView');
  tree.props.ref({ scrollResponderScrollNativeHandleToKeyboard: () => h.calls.push(1) });
  h.emit('keyboardDidShow', 500); assert.equal(h.calls.length, 0);
});
test('biometric labels match platform, not Android facial capability', async () => {
  for (const [platform, types, expected] of [['android', [2], 'Biometrics'], ['ios', [2], 'Face ID'], ['ios', [1], 'Touch ID'], ['ios', [], 'Biometrics']]) {
    const api = load('lib/biometric.ts', { 'react-native': { Platform: { OS: platform } }, 'expo-crypto': {},
      'expo-local-authentication': { supportedAuthenticationTypesAsync: async () => types,
        AuthenticationType: { FACIAL_RECOGNITION: 2, FINGERPRINT: 1 } }, 'expo-secure-store': {}, './supabase': {} }, { process: { env: {} } });
    assert.equal(await api.getBiometricLabel(), expected);
  }
});
test('health change notifications carry only the owner, unsubscribe, and cannot fail persisted saves', () => {
  const api = load('lib/healthDataChanges.ts', {}); const seen = [];
  api.subscribeHealthDataChanges(() => { throw Error('view unavailable'); });
  const unsubscribe = api.subscribeHealthDataChanges(owner => seen.push(owner));
  api.notifyHealthDataChanged('a'); unsubscribe(); api.notifyHealthDataChanged('b');
  assert.deepEqual(seen, ['a']);
});

function healthScreenHarness(platform = 'android', disconnectOnly = false) {
  const r = renderer(); let tree; const alerts = []; const health = { integration: { last_sync_at: '2026-12-04T12:00:00Z' }, authorization: 'ready',
    capability: 'available', loading: false, saving: false, error: null,
    refresh: async () => {}, connect: async () => ({ readableData: true, syncedAt: 'saved' }),
    sync: async () => ({ readableData: true, syncedAt: 'saved' }), disconnect: async () => true, openSettings: async () => {} };
  health.refresh = () => health.onRefresh?.();
  const mocks = { react: r.react, 'react-native': { Platform: { OS: platform }, AppState: {
      addEventListener: () => ({ remove() {} })
    }, Alert: {
      alert: (...args) => alerts.push(args)
    },
    ...Object.fromEntries(['Pressable', 'ScrollView', 'Text', 'View'].map(n => [n, n])) },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' }, '@expo/vector-icons': { Feather: 'Feather' },
    '@react-navigation/native': { useNavigation: () => ({ goBack() {} }), useFocusEffect: callback => r.react.useEffect(callback, [callback]) },
    '../../contexts/AuthContext': { useAuth: () => ({ user: { id: 'a' } }) },
    '../../hooks/useAppleHealth': { useAppleHealth: () => health }, '../../hooks/useHealthConnect': { useHealthConnect: () => health },
    '../../theme': { colors: {} } };
  for (const [name, type] of [['AppTopBar', 'AppTopBar'], ['InlineFormError', 'InlineFormError'], ['LimeButton', 'LimeButton'], ['mockup/ScreenHero', 'ScreenHero']]) mocks['../../components/' + name] = { __esModule: true, default: type };
  // Rings stage 1: shared primitives. PillButton keeps LimeButton's label/onPress/loading/disabled contract.
  for (const name of ['ListRow', 'Notice', 'PillButton', 'SectionLabel', 'StackHeader', 'StackScreen', 'Surface']) mocks['../../components/ui/' + name] = { __esModule: true, default: name };
  const api = load('screens/subscreens/HealthPermissionsScreen.tsx', mocks);
  const content = api.default({disconnectOnly});
  const render = () => { tree = r.render(() => content.type(content.props)); return tree; };
  render(); return { health, alerts, render, get tree() { return tree; }, async press(label) {
    const node = nodes(tree).find(n => n.props.label === label || (n.type === 'Pressable' && text(n).trim() === label));
    assert.ok(node, label); node.props.onPress(); await new Promise(resolve => setImmediate(resolve)); render();
  } };
}
test('health sync stays silent on success and empty reads; manual failures offer retry', async () => {
  const h = healthScreenHarness();
  await h.press('Sync Now');
  assert.match(text(h.tree), /Last synced/);
  assert.equal(h.alerts.length, 0);

  h.health.sync = async () => ({
    readableData: false, syncedAt: 'saved'
  });
  h.render();
  await h.press('Sync Now');
  assert.equal(h.alerts.length, 0);
  assert.doesNotMatch(text(h.tree), /no data was found|no health records/i);

  let attempts = 0;
  h.health.sync = async () => {
    attempts++;
    if (attempts === 1) {
      h.health.error = 'Could not sync.';
      return null;
    }
    h.health.error = null;
    return { readableData: true, syncedAt: 'saved' };
  };

  h.render();
  assert.equal(h.alerts.length, 0);
  await h.press('Sync Now');

  assert.equal(h.alerts.length, 1);
  assert.equal(h.alerts[0][0], 'Unable to sync');
  assert.doesNotMatch(text(h.tree), /Could not sync|Unable to sync/);

  const buttons = h.alerts[0][2];
  assert.ok(buttons.some(button => button.text === 'Close'));
  const retry = buttons.find(button => button.text === 'Try again');
  assert.ok(retry);
  retry.onPress();

  await new Promise(resolve => setImmediate(resolve));
  h.render();

  assert.equal(attempts, 2);
  assert.equal(h.alerts.length, 1);
});

test('background health errors remain silent', () => {
  const h = healthScreenHarness();
  h.health.error = 'Background refresh failed.';
  h.render();
  assert.equal(h.alerts.length, 0);
  assert.doesNotMatch(text(h.tree), /Background refresh failed/);
});

test('health presentation distinguishes partial, unavailable, disconnected and Apple linked without claiming read grants', () => {
  const h = healthScreenHarness(); h.health.authorization = 'partial'; h.render();
  assert.match(text(h.tree), /Partial access/); assert.match(text(h.tree), /Only permitted/);
  h.health.integration = null; h.health.capability = 'unsupported'; h.render();
  assert.equal(nodes(h.tree).find(n => n.props.label === 'Connect').props.disabled, true);
  assert.match(text(h.tree), /is not available/);
  h.health.capability = 'available'; h.render();
  assert.equal(nodes(h.tree).find(n => n.props.label === 'Connect').props.disabled, false);
  const apple = healthScreenHarness('ios'); assert.match(text(apple.tree), /Apple Health\s+Linked/);
  assert.doesNotMatch(text(apple.tree), /access granted/i);
});
for(const os of ['ios','android']) for(const restricted of [true,false]) test(os+' unavailable connection retries without reporting disconnected, restricted='+restricted,async()=>{
 const h=healthScreenHarness(os,restricted);
 let calls=0;
 Object.assign(h.health,{integration:null,connectionUnavailable:true,error:'offline',onRefresh:async()=>{
   calls++; h.health.connectionUnavailable=false; h.health.error=null;
 }});
 h.render();
 assert.doesNotMatch(text(h.tree),/Not connected|No connection found/i);
 assert.equal(nodes(h.tree).filter(n=>n.props.label==='Retry').length,1);
 await h.press('Retry');assert.equal(calls,1);
 assert.match(text(h.tree),restricted?/No connection found/:/Not connected/i);
});
