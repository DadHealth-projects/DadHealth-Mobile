import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
function renderShell(props) {
  const exports = {};
  const react = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: (value) => [value, () => {}], useCallback: (fn) => fn,
    useEffect: (fn) => { fn(); },
  };
  const mocks = {
    react,
    'react-native': { RefreshControl: 'RefreshControl', ScrollView: 'ScrollView', View: 'View' },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    './AppTopBar': { default: 'AppTopBar' },
    './GlobalErrorToastReporter': { default: 'Error' },
    '../contexts/NetworkContext': { useNetworkStatus: () => ({ dismissToast() {} }) },
    // 8bf325c: the shell reports presentation to the notification inbox.
    '../contexts/NotificationInboxContext': { useNotificationPresentation: () => {} },
    '../theme': { colors: {} },
    // Rings stage 1: tab screens pad their scroll content clear of the floating tab bar.
    '../navigation/tabBarLayout': { useTabBarClearance: () => 0 },
  };
  const code = ts.transpileModule(read('components/PillarScreen.tsx'), { compilerOptions: {
    jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } }).outputText;
  vm.runInNewContext(code, { exports, require: (name) => mocks[name], setTimeout: () => 1, clearTimeout() {} });
  return JSON.stringify(exports.default({ children: 'retained-workout', skeleton: 'initial-skeleton', ...props }));
}

test('Body shell keeps content mounted during refresh; first load still has skeleton', () => {
  assert.match(renderShell({ refreshing: true, preserveContentOnRefresh: true }), /retained-workout/);
  assert.doesNotMatch(renderShell({ refreshing: true, preserveContentOnRefresh: true }), /initial-skeleton/);
  assert.match(renderShell({ loading: true, preserveContentOnRefresh: true }), /initial-skeleton/);
});

test('all pillar screens preserve content during refresh', () => {
  assert.match(renderShell({ refreshing: true }), /retained-workout/);
  assert.doesNotMatch(renderShell({ refreshing: true }), /initial-skeleton/);
  assert.match(renderShell({ loading: true }), /initial-skeleton/);
});

test('optional Body summary refresh cannot replace an available dashboard', () => {
  const screen = read('screens/FitnessScreen.tsx');
  const expression = screen.match(/<PillarScreen\s+(?:ringsActions\s+)?loading=\{([^\n]+)\}/)[1];
  const evaluate = (data, loading) => vm.runInNewContext(expression, { data, loading, standalone: true, summaryLoading: true });
  assert.equal(evaluate({}, false), false);
  assert.equal(evaluate({}, true), false);
  assert.equal(evaluate(null, true), true);
  assert.match(screen, /preserveContentOnRefresh/);
});

async function runBodyRefresh(platform, shouldFail) {
  const screen = read('screens/FitnessScreen.tsx');
  const handler = screen.slice(
    screen.indexOf('  const onRefresh = useCallback('),
    screen.indexOf('  const openTdee = useCallback(')
  );

  const calls = [];
  const errors = [];
  const refreshing = [];
  const refreshInFlight = { current: false };

  const sync = async (provider) => {
    calls.push(provider);
    if (shouldFail) throw new Error('permission_denied');
    return { syncedAt: '2026-12-12T00:00:00Z' };
  };

  const callback = vm.runInNewContext(
    handler + '\nonRefresh;',
    {
      useCallback: fn => fn,
      user: { id: 'test-user' },
      Platform: { OS: platform },
      standalone: true,
      refreshInFlight,
      setRefreshing: value => refreshing.push(value),
      setHealthSyncError: value => errors.push(value),
      syncAppleHealthIfConnected: () => sync('apple'),
      syncHealthConnectIfConnected: () => sync('android'),
      refresh: async () => calls.push('dashboard'),
      refreshSummary: async () => calls.push('summary'),
      refreshLibrary: async () => calls.push('library'),
    }
  );

  await callback();

  return { calls, errors, refreshing, refreshInFlight };
}

for (const [platform, provider] of [
  ['ios', 'apple'],
  ['android', 'android'],
]) {
  test(`BUG-03: ${platform} sync failure is visible and Body still refreshes`, async () => {
    const result = await runBodyRefresh(platform, true);

    assert.deepEqual(result.calls, [
      provider, 'dashboard', 'summary', 'library'
    ]);

    assert.ok(result.errors.some(Boolean),
      'Health sync failure must be visible');

    assert.deepEqual(result.refreshing, [true, false]);
    assert.equal(result.refreshInFlight.current, false);
  });

  test(`BUG-03: ${platform} successful sync clears previous error`, async () => {
    const result = await runBodyRefresh(platform, false);

    assert.deepEqual(result.calls, [
      provider, 'dashboard', 'summary', 'library'
    ]);

    assert.ok(result.errors.includes(null));
    assert.equal(result.errors.some(Boolean), false);
    assert.deepEqual(result.refreshing, [true, false]);
  });
}
