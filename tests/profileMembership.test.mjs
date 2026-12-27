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

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

async function profileHarness() {
  const source = await read('screens/subscreens/ProfileScreen.tsx');
  const h = { owner: 'account-a', data: null, loading: false, actions: [], refreshCalls: 0,
    refresh: async () => {} };
  const slots = []; let cursor = 0;
  const react = {
    useRef(initial) { const i = cursor++; return slots[i] ??= { current: initial }; },
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = initial; return [slots[i], value => { slots[i] = value; }]; },
    useCallback: fn => fn, useEffect() {},
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
  };
  const mocks = {
    react: { ...react, default: react },
    'react-native': Object.fromEntries(['Alert', 'Image', 'Modal', 'Pressable', 'ScrollView', 'Text', 'View', 'ActivityIndicator'].map(n => [n, n])),
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@expo/vector-icons': { Feather: 'Icon' },
    '@react-navigation/native': { useNavigation: () => ({ navigate: (...args) => h.actions.push(args), goBack() {} }) },
    'expo-image-picker': {}, 'expo-image-manipulator': {},
    '../../contexts/AuthContext': { useAuth: () => ({ session: {}, user: h.owner ? { id: h.owner } : null }) },
    '../../contexts/NetworkContext': { useNetworkStatus: () => ({ isOffline: false }) },
    '../../hooks/useDashboard': { useDashboard: () => ({ data: h.data, loading: h.loading, refresh: async () => { h.refreshCalls++; await h.refresh(); } }) },
    '../../hooks/useEntitlement': { useEntitlement: state => ({ ...state, can: () => state.isPro === null ? null : state.isPro || state.trialActive === true }) },
    '../../lib/proNavigation': { navigateToProSubscription: (_, ...args) => h.actions.push(['shared', ...args]) },
    '../../lib/supabase': { supabase: {} }, '../../theme': { colors: {} },
  };
  for (const name of ['AppTopBar', 'Card', 'FadeInView']) mocks[`../../components/${name}`] = { default: name };
  // Rings stage 1: Profile is built from the shared Rings primitives.
  for (const name of ['ButtonLoadingLine', 'IconButton', 'ListRow', 'MessageModal', 'Notice', 'SectionLabel', 'StackHeader', 'StackScreen', 'Surface']) mocks[`../../components/ui/${name}`] = { default: name };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React } }).outputText,
    { exports, process: { env: {} }, require: name => {if (name === './webUrl' || name === '../lib/webUrl' || name === '../../lib/webUrl') return loadWebUrlFixture(); assert.ok(name in mocks, name); return mocks[name]; } });
  h.render = () => {
    cursor = 0; const tree = exports.default(); h.nodes = [];
    function visit(node) { if (Array.isArray(node)) node.forEach(visit); else if (node && typeof node === 'object') { h.nodes.push(node); visit(node.children); } }
    visit(tree); h.text = JSON.stringify(tree);
    h.card = h.nodes.find(n => n.props.accessibilityLabel?.startsWith('Membership.'));
    h.retry = h.nodes.find(n => n.props.accessibilityLabel === 'Try again');
  };
  h.render(); return h;
}

for (const [isPro, trialActive, title] of [[false, false, 'No active membership'], [true, false, 'Membership active'], [true, true, 'Trial active']]) {
  test(`Profile verified membership renders ${title} and keeps existing navigation`, async () => {
    const h = await profileHarness(); h.data = { isPro, trialActive }; h.render();
    assert.equal(h.card.props.accessibilityLabel, `Membership. ${title}`);
    assert.equal(h.retry, undefined);
    h.card.props.onPress(); assert.equal(h.actions.length, 1);
    assert.equal(h.actions[0][0], isPro ? 'ProSubscription' : 'shared');
    assert.doesNotMatch(h.text, /Membership status unavailable|Check your connection|View Membership|View membership details/);
  });
}

test('Profile retains verified manual/paid access through refresh and failure, but clears on account switch', async () => {
  const h = await profileHarness(); h.data = { isPro: true, trialActive: false }; h.render();
  // Card design since 1d32b15: a refresh keeps the verified title; unknown reads "Unable to load membership".
  h.data = { isPro: null, trialActive: null }; h.loading = true; h.render();
  assert.match(h.card.props.accessibilityLabel, /Membership active/); assert.doesNotMatch(h.text, /Unable to load|Tap to try again/);
  h.loading = false; h.render(); assert.match(h.card.props.accessibilityLabel, /Membership active/);
  h.owner = 'account-b'; h.render(); assert.match(h.card.props.accessibilityLabel, /Unable to load membership/);
  assert.doesNotMatch(h.card.props.accessibilityLabel, /Membership active|No active membership/);
  h.data = { isPro: false, trialActive: false }; h.render(); assert.match(h.card.props.accessibilityLabel, /No active membership/);
});

// Since 1d32b15 the whole membership card is the retry ("Tap to try again"); there is no separate button.
test('Profile unknown loading settles to one card retry; repeat taps and failed retry do not navigate', async () => {
  const h = await profileHarness(); h.loading = true; h.render();
  assert.equal(h.card.props.accessibilityLabel, 'Membership. Membership', 'neutral while loading: neither Free nor Pro');
  assert.doesNotMatch(h.text, /Unable to load|Tap to try again/);
  h.card.props.onPress(); assert.equal(h.refreshCalls, 0, 'no retry while the first load is still running');
  h.loading = false; h.render(); assert.match(h.card.props.accessibilityLabel, /Unable to load membership/);
  assert.match(h.text, /Tap to try again/);
  let reject; h.refresh = () => new Promise((_, no) => { reject = no; });
  h.card.props.onPress(); h.card.props.onPress();
  assert.equal(h.refreshCalls, 1); assert.equal(h.actions.length, 0);
  reject(Error('server error')); await new Promise(resolve => setImmediate(resolve)); h.render();
  assert.match(h.card.props.accessibilityLabel, /Unable to load membership/); assert.equal(h.actions.length, 0);
  h.refresh = async () => { h.data = { isPro: true, trialActive: true }; };
  h.card.props.onPress(); await new Promise(resolve => setImmediate(resolve)); h.render();
  assert.equal(h.refreshCalls, 2); assert.match(h.card.props.accessibilityLabel, /Trial active/); assert.equal(h.actions.length, 0);
});

test('Account Sheet provides one neutral membership destination', async () => {
  const account = await read('components/AccountSheet.tsx');

  assert.match(account, /title: 'Membership'/);
  assert.doesNotMatch(account, /Upgrade to Pro|isConfirmedFree/);
  assert.doesNotMatch(account, /useDashboard|useEntitlement/);
  assert.match(account, /const membershipRows: Row\[\] = session \?/);
  assert.match(account, /navigation\.navigate\('ProSubscription', \{\s*source: 'account_membership'/);
  assert.match(account, /closeMembership\(\(\) =>/);
  assert.match(account, /onDismiss=\{finishMembershipDismissal\}/);
  assert.equal((account.match(/navigation\.navigate\('ProSubscription'/g) ?? []).length, 1);
});
