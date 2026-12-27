import { readFileSync as readWebUrlSource } from 'node:fs';

function loadWebUrlFixture() {
  const exports = {};
  const code = ts.transpileModule(
    readWebUrlSource(new URL('../lib/webUrl.ts', import.meta.url), 'utf8'),
    { compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    }}
  ).outputText;

  vm.runInNewContext(code, {
    exports,
    process: { env: { EXPO_PUBLIC_WEB_URL: "https://www.dadhealth.co.uk" } },
  });

  return exports;
}

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const compile = (source) => ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React,
} }).outputText;
function load(path, mocks, globals = {}) {
  mocks = {
    '../ui/ButtonLoadingLine': { __esModule: true, default: 'ButtonLoadingLine' },
    '../../components/ui/ButtonLoadingLine': { __esModule: true, default: 'ButtonLoadingLine' },
    ...mocks,
  };
  const exports = {};
  vm.runInNewContext(compile(read(path)), { exports, ...globals, require(name) {if (name === './webUrl' || name === '../lib/webUrl' || name === '../../lib/webUrl') return loadWebUrlFixture();
    assert.ok(name in mocks, `Unexpected dependency: ${name}`); return mocks[name];
  } });
  return exports;
}
const monthly = 'co.uk.dadhealth.pro.monthly';
const annual = 'co.uk.dadhealth.pro.annual';
const free = { isPro: false, canPurchase: true, status: null, primaryProvider: null,
  activeProviders: [], plan: null, productId: null, currentPeriodEnd: null };
const pro = { ...free, managementProvider:'apple', isPro: true, canPurchase: false, status: 'active', primaryProvider: 'apple',
  activeProviders: ['apple'], plan: 'monthly', productId: monthly, currentPeriodEnd: '2027-01-01T00:00:00Z' };
const receipt = (id = 'transaction-1') => ({ id, productId: monthly, purchaseToken: 'mock-signed-transaction', purchaseState: 'purchased' });
const offer = (patch = {}) => ({ type: 'introductory', price: 0, paymentMode: 'free-trial', periodCount: 1,
  period: { unit: 'day', value: 7 }, ...patch });
const product = (id = monthly, group = 'group-a', intro = offer()) => ({ id, platform: 'ios', displayPrice: 'GBP 6.99',
  subscriptionGroupIdIOS: group, subscriptionOffers: intro ? [intro] : [] });
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const tick = () => new Promise((resolve) => setImmediate(resolve));

function serviceHarness(os = 'ios') {
  const h = { owner: 'owner-a', requests: [], payload: free, ownership: 'standalone', opened: [], capability: async () => true };
  h.nativeOpened = 0;
  h.nativeInit = async () => true;
  h.nativeManage = async () => { h.nativeOpened++; return []; };
  const linking = { canOpenURL: (...args) => h.capability(...args), openURL: async url => { h.opened.push(url); } };
  h.api = load('lib/nativeSubscriptions.ts', {
    'react-native': { Platform: { OS: os }, Linking: linking },
    'react-native-iap': {
      initConnection: () => h.nativeInit(),
      showManageSubscriptionsIOS: () => h.nativeManage(),
    },
    'expo-constants': { default: { appOwnership: h.ownership } },
    './supabase': { supabase: { auth: { getSession: async () => ({ data: { session: {
      access_token: 'mock-token', user: { id: h.owner },
    } }, error: null }) } } },
  }, { process: { env: { EXPO_PUBLIC_APPLE_IAP_PRO_MONTHLY_PRODUCT_ID: monthly, EXPO_PUBLIC_APPLE_IAP_PRO_ANNUAL_PRODUCT_ID: annual,
    EXPO_PUBLIC_GOOGLE_PLAY_PRO_PRODUCT_ID: 'membership',
    EXPO_PUBLIC_GOOGLE_PLAY_PRO_MONTHLY_BASE_PLAN_ID: 'monthly', EXPO_PUBLIC_GOOGLE_PLAY_PRO_ANNUAL_BASE_PLAN_ID: 'annual',
    EXPO_PUBLIC_GOOGLE_PLAY_PRO_MONTHLY_TRIAL_OFFER_ID: 'monthly-free-trial', EXPO_PUBLIC_GOOGLE_PLAY_PRO_ANNUAL_TRIAL_OFFER_ID: 'annual-free-trial' } },
    fetch: async (...args) => { h.requests.push(args); return { ok: true, json: async () => h.payload }; },
    setTimeout, clearTimeout, AbortController });
  return h;
}

function hookHarness(initial = {}) {
  const service = serviceHarness(initial.os).api;
  const slots = [], effects = []; let cursor = 0, pending = [], owner = 'owner-a';
  const depsEqual = (a, b) => a && b && a.length === b.length && a.every((value, i) => value === b[i]);
  const react = {
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial;
      return [slots[i], (value) => { slots[i] = typeof value === 'function' ? value(slots[i]) : value; }]; },
    useRef(initial) { const i = cursor++; return slots[i] ??= { current: initial }; },
    useCallback(callback, deps) { const i = cursor++; if (!depsEqual(slots[i]?.deps, deps)) slots[i] = { value: callback, deps }; return slots[i].value; },
    useMemo(callback, deps) { const i = cursor++; if (!depsEqual(slots[i]?.deps, deps)) slots[i] = { value: callback(), deps }; return slots[i].value; },
    useEffect(callback, deps) { const i = cursor++; if (!depsEqual(effects[i]?.deps, deps)) pending.push(() => {
      effects[i]?.cleanup?.(); effects[i] = { deps, cleanup: callback() };
    }); },
  };
  const h = { summary: free, checks: [], prepares: [], verifies: [], finishes: [], requests: [], changes: 0, catalogCalls: 0,
    supported: true, catalog: [product(), product(annual)], available: [], update: null, error: null, resume: null, ...initial };
  h.iap = {
    initConnection: async () => true, endConnection: async () => {},
    purchaseUpdatedListener(fn) { h.update = fn; return { remove() { if (h.update === fn) h.update = null; } }; },
    purchaseErrorListener(fn) { h.error = fn; return { remove() { if (h.error === fn) h.error = null; } }; },
    fetchProducts: async () => { h.catalogCalls++; return h.catalog; },
    isEligibleForIntroOfferIOS: async (group) => { h.checks.push(group); return true; },
    requestPurchase: async (request) => { h.requests.push(request); },
    getAvailablePurchases: async () => h.available,
    finishTransaction: async ({ purchase }) => { h.finishes.push(purchase.id); },
  };
  h.api = { ...service,
    getNativeIapModule: () => h.supported ? h.iap : null,
    loadNativeSubscriptionStatus: async () => h.summary,
    prepareNativePurchase: async (plan, account) => { h.prepares.push(account); return { provider: 'apple', productId: plan === 'monthly' ? monthly : annual, appAccountToken: account }; },
    verifyNativePurchase: async (purchase, account) => { h.verifies.push([purchase.id, account]); h.summary = pro; return h.summary; },
    openSubscriptionManagement: async () => 'external',
    loadNativeMembership: async () => [],
  };
  let now = 0, timerId = 0; const timers = new Map();
  h.advance = (ms) => { now += ms; for (const [id, timer] of [...timers]) if (timer.at <= now) { timers.delete(id); timer.fn(); } };
  h.timers = timers;
  const module = load('hooks/useNativeSubscriptions.ts', { react,
    '../contexts/NetworkContext': { useNetworkStatus: () => ({ isOffline: Boolean(h.offline) }) },
    'react-native': { Platform: { OS: initial.os ?? 'ios' }, AppState: { currentState: 'active', addEventListener(_, fn) { h.resume = fn; return { remove() {} }; } } },
    '../lib/nativeSubscriptions': h.api }, {
      setTimeout(fn, ms) { const id = ++timerId; timers.set(id, { fn, at: now + ms }); return id; },
      clearTimeout(id) { timers.delete(id); },
    });
  const changed = () => { h.changes++; };
  h.render = () => { cursor = 0; pending = []; h.result = module.useNativeSubscriptions(owner, changed, h.recovery); pending.forEach((effect) => effect()); return h.result; };
  h.flush = async () => { await tick(); h.render(); await tick(); h.render(); };
  h.switch = (next) => { owner = next; h.render(); };
  h.unmount = () => { effects.forEach((effect) => effect?.cleanup?.()); };
  h.replayEffects = () => { h.unmount(); effects.length = 0; h.render(); };
  h.render(); return h;
}

for (const period of [{ unit: 'day', value: 7 }, { unit: 'week', value: 1 }]) {
  test(`seven-day trial accepts ${period.unit}:${period.value} and keeps store prices`, async () => {
    const api = serviceHarness().api;
    const [plan] = await api.resolveNativePlanEligibility([product(monthly, 'g', offer({ period }))], async () => true);
    assert.equal(plan.trialEligibility, 'eligible'); assert.equal(plan.displayPrice, 'GBP 6.99');
  });
}
// Since e59393c (17 Nov) a plan whose store offer is not a valid free 7-day trial is 'ineligible':
// it is sold at the store price with no trial wording, rather than blocked as 'unknown'.
for (const patch of [{ paymentMode: 'pay-up-front' }, { paymentMode: 'unknown' }, { paymentMode: undefined },
  { price: 1 }, { periodCount: 2 }, { periodCount: undefined }, { period: { unit: 'day', value: 3 } }, { period: { unit: 'week', value: 7 } }]) {
  test(`invalid introductory offer never promises a trial: ${JSON.stringify(patch)}`, async () => {
    let lookups = 0;
    const [plan] = await serviceHarness().api.resolveNativePlanEligibility([product(monthly, 'g', offer(patch))], async () => { lookups += 1; return true; });
    assert.equal(plan.hasSevenDayTrial, false); assert.equal(plan.trialEligibility, 'ineligible');
    assert.equal(lookups, 0, 'an eligible account must not turn an invalid offer into a trial');
  });
}
test('eligibility uses each actual group; same group shares one lookup', async () => {
  const api = serviceHarness().api, calls = [];
  const plans = await api.resolveNativePlanEligibility([product(), product(annual, 'group-b')], async (g) => { calls.push(g); return g === 'group-a'; });
  assert.deepEqual(calls, ['group-a', 'group-b']);
  assert.equal(plans[0].trialEligibility, 'eligible'); assert.equal(plans[1].trialEligibility, 'ineligible');
  calls.length = 0;
  await api.resolveNativePlanEligibility([product(), product(annual)], async (g) => { calls.push(g); return true; });
  assert.equal(calls.length, 1);
});
test('missing group, missing offer and eligibility failure never promise a trial', async () => {
  const api = serviceHarness().api;
  // Missing group or failed lookup stays unknown (not purchasable); no offer at all is ineligible (no trial).
  for (const [row, expected] of [[product(monthly, ''), 'unknown'], [product(monthly, 'g', null), 'ineligible'], [product(), 'unknown']]) {
    const [plan] = await api.resolveNativePlanEligibility([row], async () => { throw Error('offline'); });
    assert.equal(plan.trialEligibility, expected);
    assert.notEqual(plan.trialEligibility, 'eligible');
  }
});

test('BUG-13: purchase preparation sends the authenticated account request', async () => {
  const h = serviceHarness();
  h.payload = {
    provider: 'apple',
    productId: monthly,
    appAccountToken: 'owner-a'
  };

  const result = await h.api.prepareNativePurchase('monthly', 'owner-a');

  assert.equal(h.requests.length, 1);
  const [url, options] = h.requests[0];

  assert.ok(String(url).endsWith('/api/native-subscriptions/prepare'));
  assert.equal(options.method, 'POST');
  assert.equal(new Headers(options.headers).get('Authorization'), 'Bearer mock-token');
  assert.deepEqual(JSON.parse(options.body), {
    provider: 'apple',
    plan: 'monthly'
  });
  assert.equal(result.appAccountToken, 'owner-a');
});

test('BUG-13: verification sends the signed transaction using the authenticated session', async () => {
  const h = serviceHarness();
  h.payload = { ok: true, summary: pro };

  const result = await h.api.verifyNativePurchase(receipt(), 'owner-a');

  assert.equal(h.requests.length, 1);
  const [url, options] = h.requests[0];

  assert.ok(String(url).endsWith('/api/native-subscriptions/verify/apple'));
  assert.equal(options.method, 'POST');
  assert.equal(new Headers(options.headers).get('Authorization'), 'Bearer mock-token');
  assert.deepEqual(JSON.parse(options.body), {
    signedTransaction: 'mock-signed-transaction'
  });
  assert.equal(result.isPro, true);
});

test('BUG-13: changed account cannot dispatch purchase verification', async () => {
  const h = serviceHarness();
  h.owner = 'owner-b';

  await assert.rejects(
    h.api.verifyNativePurchase(receipt(), 'owner-a'),
    /account changed/
  );

  assert.equal(h.requests.length, 0);
});

test('account-bound API rejects a changed owner before dispatch', async () => {
  const h = serviceHarness(); h.owner = 'owner-b';
  await assert.rejects(h.api.prepareNativePurchase('monthly', 'owner-a'), /account changed/);
  assert.equal(h.requests.length, 0);
});
test('account-bound API rejects an account change during response parsing', async () => {
  const h = serviceHarness();
  h.payload = { then(resolve) { h.owner = 'owner-b'; resolve(free); } };
  await assert.rejects(h.api.loadNativeSubscriptionStatus('owner-a'), /account changed/);
});
test('malformed canonical responses and wrong preparation owners are rejected', async () => {
  const h = serviceHarness();
  for (const payload of [null, {}, { ...free, isPro: 'true' }, { ...free, activeProviders: ['unexpected'] }]) {
    h.payload = payload; await assert.rejects(h.api.loadNativeSubscriptionStatus('owner-a'), /could not confirm/);
  }
  h.payload = { provider: 'apple', productId: monthly, appAccountToken: 'owner-b' };
  await assert.rejects(h.api.prepareNativePurchase('monthly', 'owner-a'), /could not prepare/);
  h.payload = { ok: false, summary: pro };
  await assert.rejects(h.api.verifyNativePurchase(receipt(), 'owner-a'), /could not verify/);
  h.payload = { ok: true, summary: pro };
  assert.equal((await h.api.verifyNativePurchase(receipt(), 'owner-a')).isPro, true);
});
test('partial catalog blocks the missing plan; unknown eligibility blocks purchase', async () => {
  const h = hookHarness(); h.catalog = [product()]; await h.flush();
  await h.result.purchase('annual'); assert.equal(h.prepares.length, 0);
  h.iap.isEligibleForIntroOfferIOS = async () => { throw Error('offline'); };
  await h.result.retry(); await h.flush();
  await h.result.purchase('monthly'); assert.equal(h.prepares.length, 0); h.unmount();
});
test('catalog Retry recovers a failed fetch and rechecks eligibility', async () => {
  const h = hookHarness(); h.iap.fetchProducts = async () => { throw Error('offline'); }; await h.flush();
  assert.equal(h.result.storeAvailable, false); assert.equal(h.result.catalogLoading, false);
  h.iap.fetchProducts = async () => h.catalog;
  await h.result.retry(); await h.flush();
  assert.equal(h.result.storeAvailable, true); assert.equal(h.result.products[0].trialEligibility, 'eligible');
  assert.equal(h.result.error, null); h.unmount();
});
test('new catalog generation discards a late eligibility result', async () => {
  const h = hookHarness(); await h.flush(); const gate = deferred();
  h.iap.isEligibleForIntroOfferIOS = () => gate.promise;
  const old = h.result.retry(); await tick();
  h.advance(15000);
  await old;
  await h.flush();
  assert.equal(h.result.catalogLoading, false);
  assert.ok(h.result.catalogError);

  h.iap.isEligibleForIntroOfferIOS = async () => false;
  await h.result.retry();
  gate.resolve(true);
  await h.flush();
  assert.equal(h.result.products[0].trialEligibility, 'ineligible'); h.unmount();
});
test('rapid taps and restore overlap dispatch only one purchase', async () => {
  const h = hookHarness(); await h.flush();
  await Promise.all([h.result.purchase('monthly'), h.result.purchase('monthly'), h.result.restore()]);
  assert.equal(h.prepares.length, 1); assert.equal(h.requests.length, 1);
  h.error({ code: 'user-cancelled' }); await h.flush();
  assert.equal(h.result.purchasing, false); assert.equal(h.result.error, null); assert.equal(h.result.notice, 'Purchase cancelled.'); h.unmount();
});
test('duplicate callbacks verify and finish once; failed verification can retry', async () => {
  const h = hookHarness(); await h.flush(); const gate = deferred();
  h.api.verifyNativePurchase = async (...args) => { h.verifies.push(args); return gate.promise; };
  h.update(receipt()); h.update(receipt()); await h.flush();
  assert.equal(h.verifies.length, 1); gate.resolve(pro); await h.flush();
  h.update(receipt()); await h.flush(); assert.equal(h.finishes.length, 1);
  h.api.verifyNativePurchase = async () => { throw Error('offline'); };
  h.update(receipt('retry')); await h.flush(); assert.match(h.result.error, /verify/);
  h.api.verifyNativePurchase = async () => pro;
  h.update(receipt('retry')); await h.flush(); assert.equal(h.finishes.length, 2); h.unmount();
});
test('pending then purchased clears pending copy; failure and cancellation clear opposing messages', async () => {
  const h = hookHarness(); await h.flush(); await h.result.purchase('monthly');
  h.update({ ...receipt(), purchaseState: 'pending' }); await h.flush();
  assert.equal(h.result.purchasing, false); assert.match(h.result.notice, /pending/);
  h.update(receipt()); await h.flush(); assert.equal(h.result.notice, 'Your membership is now active.');
  h.summary = free; await h.result.refreshStatus(); await h.flush(); await h.result.purchase('monthly');
  h.error({ code: 'network-error' }); await h.flush(); assert.equal(h.result.notice, null);
  await h.result.purchase('monthly'); h.error({ code: 'user-cancelled' }); await h.flush();
  assert.equal(h.result.error, null); h.unmount();
});
test('finish failure keeps canonical access and retries only finishing', async () => {
  const h = hookHarness(); await h.flush();
  h.iap.finishTransaction = async () => { throw Error('store unavailable'); };
  h.update(receipt()); await h.flush();
  assert.equal(h.result.status.isPro, true); assert.match(h.result.error, /store completion failed/);
  assert.equal(h.changes, 1); assert.equal(h.verifies.length, 1);
  h.available = [receipt()]; h.iap.finishTransaction = async ({ purchase }) => h.finishes.push(purchase.id);
  await h.result.restore(); await h.flush();
  assert.equal(h.verifies.length, 1); assert.equal(h.finishes.length, 1); assert.equal(h.result.error, null); h.unmount();
});
test('false canonical access and Stripe/manual-only access never claim an Apple success', async () => {
  for (const summary of [free, { ...pro, primaryProvider: 'stripe', activeProviders: ['stripe'] },
    { ...pro, primaryProvider: 'manual', activeProviders: [] }]) {
    const h = hookHarness(); await h.flush(); h.api.verifyNativePurchase = async () => summary;
    h.update(receipt()); await h.flush();
    assert.doesNotMatch(h.result.notice, /now active/); assert.equal(h.result.status.isPro, summary.isPro); h.unmount();
  }
});
test('empty restore refreshes canonical status without claiming restored access', async () => {
  const h = hookHarness(); await h.flush(); h.summary = pro;
  await h.result.restore(); await h.flush();
  assert.equal(h.result.status.isPro, true); assert.match(h.result.notice, /No active/); assert.equal(h.verifies.length, 0); h.unmount();
});
test('expired and missing-token restores are truthful; failures remain retryable', async () => {
  const h = hookHarness(); await h.flush(); h.available = [receipt()];
  h.api.verifyNativePurchase = async () => free;
  await h.result.restore(); await h.flush(); assert.match(h.result.notice, /No active/);
  h.available = [{ ...receipt('missing'), purchaseToken: null }];
  await h.result.restore(); await h.flush(); assert.equal(h.result.notice, null); assert.match(h.result.error, /could not be restored/);
  h.iap.getAvailablePurchases = async () => { throw Error('store offline'); };
  await h.result.restore(); await h.flush(); assert.equal(h.result.restoring, false); assert.match(h.result.error, /could not complete restore/); h.unmount();
});
test('partial restore keeps verified access, reports failures and continues after wrong-account item', async () => {
  const h = hookHarness(); await h.flush(); h.available = [receipt('wrong-account'), receipt('valid')];
  h.api.verifyNativePurchase = async (purchase) => {
    if (purchase.id === 'wrong-account') throw new h.api.NativeSubscriptionError('Another account owns this purchase.', 'already_linked');
    h.summary = pro; return pro;
  };
  await h.result.restore(); await h.flush();
  assert.equal(h.result.status.isPro, true); assert.equal(h.result.notice, null); assert.match(h.result.error, /membership is confirmed, but restore is incomplete/);
  assert.deepEqual(h.finishes, ['valid']); h.unmount();
});
test('restore callback duplication and repeated restore taps do not duplicate verification', async () => {
  const h = hookHarness(); await h.flush(); const gate = deferred();
  h.iap.getAvailablePurchases = () => gate.promise;
  const restore = h.result.restore(); void h.result.restore(); void h.result.purchase('monthly');
  h.update(receipt()); gate.resolve([receipt(), receipt()]); await restore; await h.flush();
  assert.equal(h.verifies.length, 1); assert.equal(h.finishes.length, 1); assert.equal(h.prepares.length, 0); h.unmount();
});
test('account switch during preparation prevents opening the old account purchase sheet', async () => {
  const h = hookHarness(); await h.flush(); const gate = deferred();
  h.api.prepareNativePurchase = () => gate.promise;
  const work = h.result.purchase('monthly'); h.switch('owner-b'); await h.flush();
  gate.resolve({ provider: 'apple', productId: monthly, appAccountToken: 'owner-a' }); await work; await h.flush();
  assert.equal(h.requests.length, 0); assert.equal(h.result.purchasing, false); h.unmount();
});
test('account switch during verification discards result and does not finish unowned work', async () => {
  const h = hookHarness(); await h.flush(); const gate = deferred();
  h.api.verifyNativePurchase = () => gate.promise; h.update(receipt());
  h.switch('owner-b'); await h.flush(); gate.resolve(pro); await h.flush();
  assert.equal(h.result.status.isPro, false); assert.equal(h.result.notice, null); assert.equal(h.finishes.length, 0); assert.equal(h.changes, 0); h.unmount();
});
test('account switch during restore lookup prevents verification under the new account', async () => {
  const h = hookHarness(); await h.flush(); const gate = deferred();
  h.iap.getAvailablePurchases = () => gate.promise; const work = h.result.restore();
  h.switch('owner-b'); await h.flush(); gate.resolve([receipt()]); await work; await h.flush();
  assert.equal(h.verifies.length, 0); assert.equal(h.result.notice, null); h.unmount();
});
test('late catalog result after account change cannot publish old eligibility', async () => {
  const h = hookHarness(); await h.flush(); const gate = deferred();
  h.iap.isEligibleForIntroOfferIOS = () => gate.promise; const work = h.result.retry(); await tick();
  h.iap.isEligibleForIntroOfferIOS = async () => false; h.switch('owner-b'); await h.flush();
  gate.resolve(true); await work; await h.flush(); assert.equal(h.result.products[0].trialEligibility, 'ineligible'); h.unmount();
});
test('unmount during verification suppresses all late finish/UI refresh work', async () => {
  const h = hookHarness(); await h.flush(); const gate = deferred();
  h.api.verifyNativePurchase = () => gate.promise; h.update(receipt()); h.unmount(); gate.resolve(pro); await tick();
  assert.equal(h.finishes.length, 0); assert.equal(h.changes, 0);
});
test('same-account refresh retains canonical access; Pro resume skips purchase catalog', async () => {
  const h = hookHarness({ summary: pro }); await h.flush(); const gate = deferred();
  h.api.loadNativeSubscriptionStatus = () => gate.promise; const work = h.result.retry(); h.render();
  assert.equal(h.result.status.isPro, true); gate.reject(Error('offline')); await work; await h.flush();
  assert.equal(h.result.status.isPro, true); const count = h.catalogCalls;
  h.api.loadNativeSubscriptionStatus = async () => pro; await h.result.retry(); await h.flush();
  h.resume('background'); h.resume('active'); await h.flush();
  assert.equal(h.catalogCalls, count); assert.equal(h.result.status.isPro, true); h.unmount();
});
test('Expo Go keeps canonical access without loading store products', async () => {
  const h = hookHarness({ supported: false, summary: pro }); await h.flush();
  assert.equal(h.result.status.isPro, true); assert.equal(h.result.storeSupported, false);
  assert.equal(h.catalogCalls, 0); assert.equal(h.result.catalogLoading, false); h.unmount();
});

function screen(overrides = {}, harness = {}) {
  const actions = [], state = { status: free, statusConfirmed:true, products: [{ plan: 'annual', displayPrice: 'GBP 49.99', trialEligibility: 'eligible', hasSevenDayTrial: true }],
    loading: false, catalogLoading: false, statusLoading: false, storeAvailable: true, storeSupported: true,
    retry: () => actions.push('retry'), purchase: () => actions.push('purchase'), restore: () => actions.push('restore'), manage: () => actions.push('manage'), ...overrides };
  const react = { useEffect: () => {}, useCallback: (fn) => fn, useMemo: (fn) => fn(), useState: (initial) => [initial, () => {}],
    useReducer: (_reducer, initial) => [initial, () => {}],
    createElement: (type, props, ...children) => typeof type === 'function' ? type({ ...props, children }) : ({ type, props: props ?? {}, children }), ...harness.react };
  const mocks = { react: { ...react, default: react },
    'react-native': { Platform: { OS: 'ios' }, ActivityIndicator: 'ActivityIndicator', Pressable: 'Pressable', ScrollView: 'ScrollView', Text: 'Text', View: 'View', AppState: harness.appState },
    '@expo/vector-icons': { Feather: 'Icon', MaterialCommunityIcons: 'Icon' }, '@react-navigation/native': {
      useNavigation: () => ({ canGoBack: () => harness.back !== false, goBack: () => actions.push('back'), navigate: (route) => actions.push(route) }), useRoute: () => ({ params: { source: 'settings', context: overrides.context } }),
      useIsFocused: () => harness.focused !== false,
    }, 'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '../../contexts/AuthContext': { useAuth: () => ({ user: { id: harness.owner ?? 'owner-a' } }) },
    '../../contexts/NetworkContext': { useNetworkStatus: () => ({ isOffline: Boolean(overrides.offline), dismissToast() {} }) },
    '../../hooks/useDashboard': { refreshDashboardForUser() {} },
    '../../components/subscriptions/MembershipSupportSection': load('components/subscriptions/MembershipSupportSection.tsx', {
      react: { ...react, default: react },
      'react-native': {
        View:'View', Text:'Text', Pressable:'Pressable'
      },
      '@expo/vector-icons': {Feather:'Icon'},
      '../../theme': {colors:{}},
    }),
    '../../hooks/useTherapists': { useTherapists: (id,mode) => {
      assert.equal(id,harness.owner ?? 'owner-a'); assert.equal(mode,'access'); return {allowed:harness.directoryAllowed};
    }},
    '../../hooks/useNativeSubscriptions': { useNativeSubscriptions: () => state },
    '../../components/ui/MessageModal': { __esModule:true, default:'MessageModal' },
    '../../components/subscriptions/MembershipRestoredModal': {__esModule:true,default:'Restored'},
    '../../lib/subscriptionUiState': load('lib/subscriptionUiState.ts', {}),
    '../../theme': { colors: {} },
    '../../contexts/NotificationInboxContext': { useNotificationPresentation() {} },
    '../../hooks/useAnalyticsPresentation': { useAnalyticsPresentation: () => () => {} },
    '../../lib/analyticsContract': { upgradeSource: (source) => source },
    '../../lib/nativeSubscriptions': { trialDisclosure: serviceHarness().api.trialDisclosure },
  };
  for (const name of ['AppTopBar', 'InlineFormError', 'CrisisSupportSheet', 'LimeButton', 'mockup/ScreenHero', 'subscriptions/CancellationFlow', 'skeleton/SkeletonBlock']) mocks[`../../components/${name}`] = { __esModule: true, default: name };
  mocks['../../components/subscriptions/CancellationFlow'] = { __esModule: true, ...load('components/subscriptions/CancellationFlow.tsx', {
    '../ui/MessageModal': mocks['../../components/ui/MessageModal'],
    react: { ...react, default: react }, 'react-native': mocks['react-native'], '@expo/vector-icons': mocks['@expo/vector-icons'],
    'react-native-safe-area-context': mocks['react-native-safe-area-context'], 'expo-crypto': { randomUUID: () => 'test' },
    '../FormKeyboard': { FormScrollView: 'ScrollView' },
    '../../lib/nativeSubscriptions': {}, '../../theme': { colors: {} }, '../../lib/offlineStorage': { enqueueOfflineWrite: async () => {} },
  }) };
  const module = load('screens/subscreens/ProSubscriptionScreen.tsx', mocks, harness.globals);
  const tree = module.default(harness.props), nodes = [];
  function visit(node) { if (Array.isArray(node)) node.forEach(visit); else if (node && typeof node === 'object') {
    nodes.push(node); visit(node.children); visit(node.props?.leftAccessory);
  } }
  visit(tree); return { nodes, text: JSON.stringify(tree), actions };
}
test('paywall opens only the authorised directory and keeps purchase recovery and crisis actions',()=>{
  for (const membershipRecovery of [true,false]) {
    const harness={props:{membershipRecovery},directoryAllowed:true};
    const h=screen({purchaseCheckRequired:true},harness);
    const entry=h.nodes.find(n=>n.type==='Pressable' && JSON.stringify(n.children).includes('Find a Therapist'));
    assert.ok(entry && !entry.props.disabled);
    entry.props.onPress();
    assert.deepEqual(h.actions,['TherapistDirectory']);
    h.nodes.find(n=>n.props.accessibilityLabel==='Check membership').props.onPress();
    assert.deepEqual(h.actions,['TherapistDirectory','restore']);
    for(const directoryAllowed of [false,undefined]){
      const hidden=screen({}, {...harness,directoryAllowed});
      assert.doesNotMatch(hidden.text,/Find a Therapist/);
      assert.match(hidden.text,/Crisis support/);
    }
  }
});
test('paywall renders trial/paid CTAs, blocks unknown/loading and preserves Back', () => {
  const trial = screen();
  assert.match(trial.text, /START MY 7-DAY FREE TRIAL/);
  assert.ok(trial.nodes.some((n) => n.type === 'Pressable' && n.props.accessibilityLabel === 'Start my 7-day free trial'));
  assert.match(trial.text, /Payment details are required to start your free trial\. Your trial ends on (\d{1,2} [A-Z][a-z]+ \d{4})\. Unless you cancel before it ends, your first payment of GBP 49\.99 will be taken on \1, then GBP 49\.99 every year until you cancel\./);
  const paid = screen({ products: [{ plan: 'annual', displayPrice: 'GBP 49.99', trialEligibility: 'ineligible' }] });
  assert.match(paid.text, /GBP 49\.99 today, then GBP 49\.99 each year until you cancel/);
  assert.match(paid.text, /Subscribe/); assert.doesNotMatch(paid.text, /START MY 7-DAY|Start my 7-day|trial ends|first payment/);
  const unknown = screen({ products: [{ plan: 'annual', displayPrice: 'GBP 49.99', trialEligibility: 'unknown' }] });
  assert.equal(unknown.nodes.filter((n) => n.type === 'Pressable' && ['Start my 7-day free trial', 'Subscribe'].includes(n.props.accessibilityLabel)).length, 0);
  assert.doesNotMatch(unknown.text, /trial ends|first payment/);
  const missingOffer = screen({products:[{plan:'annual',displayPrice:'GBP 49.99',trialEligibility:'eligible',hasSevenDayTrial:false}]});
  assert.doesNotMatch(missingOffer.text,/START MY 7-DAY|Start my 7-day|trial ends|GBP 49.99 today/);
  assert.equal(missingOffer.nodes.some(n=>n.props.accessibilityLabel==='Subscribe'),false);
  assert.doesNotMatch(unknown.text, /"Retry"/);
  unknown.nodes.find((n) => n.props?.accessibilityLabel === 'Close membership').props.onPress();
  assert.deepEqual(unknown.actions, ['back']);
  const loading = screen({ catalogLoading: true, products: [], storeAvailable: false }); assert.doesNotMatch(loading.text, /START MY 7-DAY|Start my 7-day|Subscribe"|trial ends|first payment/);
  assert.doesNotMatch(loading.text, /Checking subscription|"Retry"/);
  const unsupported = screen({ products: [], storeAvailable: false, storeSupported: false });
  assert.doesNotMatch(unsupported.text, />Retry|"Retry"/); assert.match(unsupported.text, /available on this device/);
});

test('loaded paywall keeps its CTA and wording during refresh but blocks purchase until settled', () => {
  for (const eligibility of ['eligible', 'ineligible']) {
    const products = [{ plan: 'annual', displayPrice: 'GBP 49.99', trialEligibility: eligibility, hasSevenDayTrial: eligibility === 'eligible' }];
    const label = eligibility === 'eligible' ? 'Start my 7-day free trial' : 'Subscribe';
    for (const progress of [{ catalogLoading: true }, { statusLoading: true }]) {
      const refreshing = screen({ products, ...progress });
      const button = refreshing.nodes.find(n => n.type === 'Pressable' && n.props.accessibilityLabel === label);
      assert.ok(button);
      assert.equal(button.props.disabled, true);
      assert.match(refreshing.text, /GBP 49.99/);
    }
    const ready = screen({ products });
    const button = ready.nodes.find(n => n.type === 'Pressable' && n.props.accessibilityLabel === label);
    assert.equal(Boolean(button.props.disabled), false);
    button.props.onPress();
    assert.deepEqual(ready.actions, ['purchase']);
  }
});


test('late finish failure after account switch cannot overwrite the new account UI', async () => {
  const h = hookHarness(); await h.flush(); const gate = deferred();
  h.iap.finishTransaction = () => gate.promise; h.update(receipt()); await h.flush();
  assert.equal(h.result.status.isPro, true);
  h.summary = free; h.switch('owner-b'); await h.flush(); const changes = h.changes;
  gate.reject(Error('late finish failure')); await h.flush();
  assert.equal(h.result.status.isPro, false); assert.equal(h.result.error, null);
  assert.equal(h.result.notice, null); assert.equal(h.changes, changes); h.unmount();
});
test('retrying an unfinished transaction cannot restore an obsolete cached Pro summary', async () => {
  const h = hookHarness(); await h.flush();
  h.iap.finishTransaction = async () => { throw Error('offline'); }; h.update(receipt()); await h.flush();
  h.summary = free; await h.result.refreshStatus(); await h.flush();
  h.available = [receipt()]; h.iap.finishTransaction = async () => {};
  await h.result.restore(); await h.flush();
  assert.equal(h.result.status.isPro, false); assert.match(h.result.notice, /No active/);
  assert.equal(h.verifies.length, 1); h.unmount();
});
test('pending queued callback does not strand a later purchased callback', async () => {
  const h = hookHarness(); await h.flush(); const gate = deferred();
  h.api.verifyNativePurchase = async (purchase) => { h.verifies.push(purchase.id); return purchase.id === 'first' ? gate.promise : pro; };
  h.update(receipt('first')); h.update({ ...receipt('pending'), purchaseState: 'pending' }); h.update(receipt('last'));
  gate.resolve(pro); await h.flush();
  assert.deepEqual(h.finishes, ['first', 'last']); assert.equal(h.result.purchasing, false); h.unmount();
});
test('canonical refresh failure after restore preserves verified access without claiming restore completion', async () => {
  const h = hookHarness(); await h.flush(); h.available = [receipt()];
  h.api.loadNativeSubscriptionStatus = async () => { throw Error('offline'); };
  await h.result.restore(); await h.flush();
  assert.equal(h.result.status.isPro, true); assert.equal(h.result.notice, null);
  assert.match(h.result.error, /could not complete restore/); assert.equal(h.result.restoring, false); h.unmount();
});
test('unmount during catalog and restore discards late work', async () => {
  const h = hookHarness(); await h.flush(); const catalog = deferred(), store = deferred();
  h.iap.fetchProducts = () => catalog.promise; const refresh = h.result.retry();
  h.iap.getAvailablePurchases = () => store.promise; const restore = h.result.restore();
  await tick(); h.unmount(); catalog.resolve(h.catalog); store.resolve([receipt()]);
  await Promise.all([refresh, restore]); assert.equal(h.verifies.length, 0); assert.equal(h.changes, 0);
});
test('paid-only purchase uses the same backend preparation; preparation mismatch never opens Apple', async () => {
  const h = hookHarness(); await h.flush(); h.iap.isEligibleForIntroOfferIOS = async () => false;
  await h.result.retry(); await h.flush();
  await h.result.purchase('monthly'); assert.equal(h.requests.length, 1);
  h.error({ code: 'user-cancelled' }); await h.flush();
  h.api.prepareNativePurchase = async () => ({ provider: 'apple', productId: 'wrong-product', appAccountToken: 'owner-a' });
  await h.result.purchase('monthly'); await h.flush();
  assert.equal(h.requests.length, 1); assert.equal(h.result.purchasing, false); assert.ok(h.result.error); h.unmount();
});
test('unknown canonical access stays unknown after retry failure', async () => {
  const h = hookHarness(); await h.flush();
  h.api.loadNativeSubscriptionStatus = async () => { throw Error('offline'); };
  h.switch('owner-b'); await h.flush();
  assert.equal(h.result.status, null); assert.equal(h.result.loading, false);
  await h.result.purchase('monthly'); assert.equal(h.requests.length, 0);
  await h.result.retry(); await h.flush(); assert.equal(h.result.status, null); h.unmount();
});

test('effect cleanup/restart cannot revive an old verification result', async () => {
  const h = hookHarness(); await h.flush(); const gate = deferred();
  h.api.verifyNativePurchase = () => gate.promise;
  h.update(receipt()); h.replayEffects(); await h.flush();
  gate.resolve(pro); await h.flush();
  assert.equal(h.result.status.isPro, false); assert.equal(h.result.notice, null);
  assert.equal(h.finishes.length, 0); assert.equal(h.changes, 0); h.unmount();
});


// Since 85f4e19 (14 Nov) a settled store request is not treated as a failed confirmation: the
// purchase event can arrive later. The wait ends on the store's own purchase or error event.
test('settled request without an event keeps waiting for the store, then a store cancel releases it', async () => {
  const h = hookHarness(); await h.flush(); await h.result.purchase('monthly'); await h.flush();
  assert.equal(h.result.purchasing, true); assert.equal(h.result.status.isPro, false);
  assert.equal(h.result.notice, null, 'no false "confirmation has not arrived" message');
  assert.equal(h.requests.length, 1); assert.equal(h.verifies.length, 0, 'no automatic retry or verification');
  h.error({ code: 'user-cancelled' }); await h.flush();
  assert.equal(h.result.purchasing, false); assert.match(h.result.notice, /Purchase cancelled/);
  await h.result.restore(); await h.flush(); assert.match(h.result.notice, /No active/); h.unmount();
});
test('request settlement cannot release verification that a callback already owns', async () => {
  const h = hookHarness(); await h.flush(); const request = deferred(), verify = deferred();
  h.iap.requestPurchase = () => request.promise; h.api.verifyNativePurchase = () => verify.promise;
  const work = h.result.purchase('monthly'); await tick(); h.update(receipt());
  request.resolve(); await work; await h.flush();
  assert.equal(h.result.purchasing, true); assert.equal(h.result.notice, null);
  await h.result.restore(); assert.equal(h.finishes.length, 0);
  verify.resolve(pro); await h.flush(); assert.equal(h.result.purchasing, false);
  assert.equal(h.result.notice, 'Your membership is now active.'); h.unmount();
});
test('late purchased callback after normal settlement still verifies once', async () => {
  const h = hookHarness(); await h.flush(); await h.result.purchase('monthly'); await h.flush();
  h.update(receipt()); h.update(receipt()); await h.flush();
  assert.equal(h.verifies.length, 1); assert.equal(h.finishes.length, 1);
  assert.equal(h.result.notice, 'Your membership is now active.'); h.unmount();
});
test('pending and cancellation events before request settlement retain their outcomes', async () => {
  for (const outcome of ['pending', 'cancelled']) {
    const h = hookHarness(); await h.flush(); const request = deferred();
    h.iap.requestPurchase = () => request.promise;
    const work = h.result.purchase('monthly'); await tick();
    if (outcome === 'pending') h.update({ ...receipt(), purchaseState: 'pending' });
    else h.error({ code: 'user-cancelled' });
    request.resolve(); await work; await h.flush();
    assert.equal(h.result.purchasing, false);
    assert.match(h.result.notice, outcome === 'pending' ? /pending approval/ : /Purchase cancelled/);
    assert.doesNotMatch(h.result.notice, /confirmation has not arrived/); h.unmount();
  }
});
test('request rejection remains an error rather than neutral confirmation copy', async () => {
  const h = hookHarness(); await h.flush();
  h.iap.requestPurchase = async () => { throw { code: 'network-error' }; };
  await h.result.purchase('monthly'); await h.flush();
  assert.equal(h.result.purchasing, false); assert.equal(h.result.notice, null);
  assert.match(h.result.error, /store could not|store couldn/); h.unmount();
});
test('old request settlement cannot clear a new account operation', async () => {
  const h = hookHarness(); await h.flush(); const old = deferred(), current = deferred();
  h.iap.requestPurchase = () => old.promise;
  const previous = h.result.purchase('monthly'); await tick(); h.switch('owner-b'); await h.flush();
  h.iap.requestPurchase = () => current.promise;
  const next = h.result.purchase('monthly'); await tick(); old.resolve(); await previous; await h.flush();
  assert.equal(h.result.purchasing, true); assert.equal(h.result.notice, null);
  current.resolve(); await next; await h.flush();
  assert.equal(h.result.purchasing, true, 'the new account still waits for its own store outcome');
  h.error({ code: 'user-cancelled' }); await h.flush(); assert.equal(h.result.purchasing, false); h.unmount();
});
test('unmount suppresses neutral confirmation from a late request settlement', async () => {
  const h = hookHarness(); await h.flush(); const request = deferred();
  h.iap.requestPurchase = () => request.promise;
  const work = h.result.purchase('monthly'); await tick(); h.unmount(); request.resolve(); await work; h.render();
  assert.equal(h.result.notice, null); assert.equal(h.changes, 0);
});
test('restore confirmation survives rerender and clears on acknowledgement or account change',async()=>{
 const h=hookHarness();await h.flush();h.available=[receipt()];
 await h.result.restore();await h.flush();h.render();
 assert.equal(h.result.restoreConfirmed,true);
 await h.result.restore();await h.flush();
 assert.equal(h.verifies.length,1);
 const late=h.result.dismissRestore;
 h.switch('owner-b');await h.flush();
 assert.equal(h.result.restoreConfirmed,false);
 assert.equal(late(),false);
 h.unmount();
});
test('only explicit clean restore can request confirmation',async()=>{
 for(const mode of ['empty','pending','mixed','automatic','check','conflict','failed']){
   const h=hookHarness({os:mode==='mixed'||mode==='pending'?'android':'ios'});await h.flush();
   const pending={...receipt('pending'),purchaseState:'pending'};
   h.available=mode==='empty'?[]:mode==='pending'?[pending]:mode==='mixed'?[receipt(),pending]:[receipt()];
   if(mode==='mixed')h.api.verifyNativePurchase=async()=>h.summary={...pro,activeProviders:['google']};
   if(mode==='conflict'||mode==='failed')h.api.verifyNativePurchase=async()=>{throw new h.api.NativeSubscriptionError('Error',mode==='conflict'?'already_linked':'verification_failed');};
   if(mode==='automatic')h.update(receipt());else await h.result.restore(mode!=='check');
   await h.flush();assert.equal(h.result.restoreConfirmed,false,mode);h.unmount();
 }
});
test('restore finish failure reports confirmed access only; successful retry reports restored', async () => {
  const h = hookHarness(); await h.flush(); h.available = [receipt()];
  h.iap.finishTransaction = async () => { throw Error('finish failed'); };
  await h.result.restore(); await h.flush();
  assert.equal(h.result.status.isPro, true); assert.equal(h.result.notice, null);
  assert.match(h.result.error, /membership is confirmed, but store completion needs attention/);
  h.iap.finishTransaction = async ({ purchase }) => h.finishes.push(purchase.id);
  await h.result.restore(); await h.flush();
  assert.equal(h.verifies.length, 1); assert.equal(h.result.error, null);
  assert.equal(h.result.notice,null); assert.equal(h.result.restoreConfirmed,true); h.unmount();
});
test('finish failure with canonical false never claims confirmed Pro access', async () => {
  const h = hookHarness(); await h.flush(); h.available = [receipt()];
  h.api.verifyNativePurchase = async () => free;
  h.iap.finishTransaction = async () => { throw Error('finish failed'); };
  await h.result.restore(); await h.flush();
  assert.equal(h.result.status.isPro, false); assert.equal(h.result.notice, null);
  assert.match(h.result.error, /no active store subscription was confirmed/);
  assert.doesNotMatch(h.result.error, /membership is confirmed|has been restored/); h.unmount();
});


test('status failure never becomes a catalog failure, including Expo Go', async () => {
  for (const supported of [true, false]) {
    const h = hookHarness({ supported }); await h.flush();
    h.api.loadNativeSubscriptionStatus = async () => { throw Error('backend unavailable'); };
    await h.result.retry(); await h.flush();
    assert.match(h.result.statusError, /confirm/); assert.equal(h.result.catalogError, null);
    assert.equal(h.result.actionError, null); assert.equal(h.result.catalogLoading, false);
    h.unmount();
  }
});
test('catalog-only failure leaves canonical status intact and separate from action errors', async () => {
  const h = hookHarness(); await h.flush();
  h.iap.fetchProducts = async () => { throw Error('store unavailable'); };
  await h.result.retry(); await h.flush();
  assert.equal(h.result.statusError, null); assert.match(h.result.catalogError, /subscription options/);
  assert.equal(h.result.status.isPro, false);
  h.iap.getAvailablePurchases = async () => { throw Error('restore failed'); };
  await h.result.restore(); await h.flush(); assert.match(h.result.actionError, /complete restore/);
  h.iap.fetchProducts = async () => h.catalog;
  await h.result.retry(); await h.flush(); assert.equal(h.result.catalogError, null);
  assert.match(h.result.actionError, /complete restore/); h.unmount();
});
test('offline to online automatically recovers and retains verified access', async () => {
  const h = hookHarness({ summary: pro }); await h.flush();
  h.offline = true; h.render(); await h.result.retry(); await h.flush();
  assert.match(h.result.statusError, /offline/); assert.equal(h.result.status.isPro, true);
  h.offline = false; h.render(); await h.flush();
  assert.equal(h.result.statusError, null);
  assert.equal(h.result.status.isPro, true);
  const gate = deferred(); h.api.loadNativeSubscriptionStatus = () => gate.promise;
  const retry = h.result.retry(); h.render();
  assert.equal(h.result.statusError, null); assert.equal(h.result.statusLoading, true);
  assert.equal(h.result.status.isPro, true);
  gate.reject(Error('still unavailable')); await retry; await h.flush();
  assert.equal(h.result.statusLoading, false); assert.match(h.result.statusError, /confirm/);
  await h.flush(); assert.match(h.result.statusError, /confirm/);
  h.api.loadNativeSubscriptionStatus = async () => pro;
  await h.result.retry(); await h.flush(); assert.equal(h.result.statusError, null); h.unmount();
});
test('Pro rendering preserves action errors and removes routine Retry presentation', () => {
  const heading = screen({ context: 'Dad Health membership' });
  assert.equal(heading.nodes.filter((n) => n.type === 'Text' && n.children.includes('Dad Health membership')).length, 1);
  assert.equal(heading.nodes.filter((n) => n.type === 'Text' && n.children.includes('DAD HEALTH MEMBERSHIP')).length, 1);
  const unknown = screen({ status: null, statusError: 'Status failed', catalogError: 'Catalog failed' });
  assert.equal(unknown.nodes.filter((n) => n.type === 'MessageModal' && n.props.message).length, 0);
  assert.match(unknown.text, /membership is temporarily unavailable/);
  assert.doesNotMatch(unknown.text, /Status failed|Catalog failed|"Retry"/);
  const busy = screen({ status: null, statusLoading: true, catalogLoading: true });
  assert.equal(busy.nodes.filter((n) => n.type === 'MessageModal' && n.props.message).length, 0);
  // Client instruction: no blocking "Checking your subscription" text; show the screen's skeleton instead.
  assert.doesNotMatch(busy.text, /Checking your subscription/);
  assert.ok(busy.nodes.some((n) => n.props?.accessibilityLabel === 'Loading your subscription'));
  assert.doesNotMatch(busy.text, /START MY 7-DAY|Subscribe|Everything is unlocked|Membership active/, 'unknown access is neither Free nor Pro');
  const proRetry = screen({ status: pro, statusLoading: true, catalogLoading: true });
  assert.match(proRetry.text, /Everything is unlocked/);
  assert.doesNotMatch(proRetry.text, /Checking subscription|"Retry"/);
  assert.equal(proRetry.nodes.filter((n) => n.type === 'MessageModal' && n.props.message).length, 0);
  const offline = screen({ offline: true, status: null, statusError: 'Status failed' });
  assert.match(offline.text, /membership will update when you reconnect/);
  assert.doesNotMatch(offline.text, /"Retry"/);
  const action = screen({ statusError: 'Status failed', actionError: 'Restore incomplete', notice: 'Old success' });
  assert.deepEqual(action.nodes.filter(n => n.type === 'MessageModal').map(n => n.props.message), ['Restore incomplete']); assert.doesNotMatch(action.text, /Status failed|Old success/);
});


test('membership optional metadata cannot erase verified canonical Pro access', async()=>{
 const h=serviceHarness();h.payload={isPro:true,canPurchase:false,activeProviders:['apple'],plan:'invalid',primaryProvider:'unknown'};
 const status=await h.api.loadNativeSubscriptionStatus('owner-a');assert.equal(status.isPro,true);assert.equal(status.plan,null);assert.equal(status.primaryProvider,null);assert.equal(status.currentPeriodEnd,null);
});
for(const [provider,plan] of [['apple','monthly'],['stripe','annual']]) test(`membership renders verified ${provider} ${plan} details`,()=>{
 const h=screen({status:{...pro,primaryProvider:provider,managementProvider:provider,plan}});
 assert.match(h.text,/Membership/);assert.match(h.text,/"Active"/);assert.match(h.text,new RegExp(plan==='monthly'?'Monthly':'Annual'));assert.match(h.text,/Current period ends/);
 assert.equal(h.nodes.filter(n=>n.type==='Pressable'&&n.props.accessibilityLabel==='Manage subscription').length,1);
 assert.ok(h.nodes.some(n=>n.props.accessibilityLabel==='Close membership'));assert.doesNotMatch(h.text,/Renews on|Next payment|Cancellation date/);
});
test('manual, trial, overlap and missing billing information use truthful membership wording',()=>{
 const manual=screen({status:{...pro,primaryProvider:'manual',plan:null,currentPeriodEnd:null,activeProviders:[]}});
 assert.match(manual.text,/Membership provided by Dad Health/);assert.doesNotMatch(manual.text,/Manage subscription|Billed through|Current period ends/);
 assert.match(screen({status:{...pro,status:'trialing'}}).text,/"Free trial"/);
 assert.match(screen({status:{...pro,activeProviders:['apple','stripe']}}).text,/Another active subscription may exist/);
 const unknown=screen({status:{...pro,primaryProvider:null,plan:'invalid',currentPeriodEnd:'invalid'}});
 assert.match(unknown.text,/Everything is unlocked/);assert.doesNotMatch(unknown.text,/Manage subscription|Billed through|Current period ends|invalid/);
});
test('Free and expired preserve paywall; missing access never becomes Free',()=>{
 for(const status of [free,{...free,status:'expired'}]) {const h=screen({status});assert.match(h.text,/START MY 7-DAY FREE TRIAL/);assert.ok(h.nodes.some(n=>n.props.accessibilityLabel==='Close membership'));assert.doesNotMatch(h.text,/Membership/);}
 const unknown=screen({status:null,statusError:'Could not verify access',products:[]});assert.doesNotMatch(unknown.text,/START MY 7-DAY|Start my 7-day|free trial ends|Everything is unlocked/);assert.match(unknown.text,/membership is temporarily unavailable/);
 const loadingScreen=screen({status:null,loading:true});
 assert.ok(loadingScreen.nodes.some(n=>n.props?.accessibilityLabel==='Loading your subscription'));
 assert.doesNotMatch(loadingScreen.text,/Checking your subscription|START MY 7-DAY|Everything is unlocked/);
 assert.match(screen({status:pro,offline:true,statusError:'Offline'}).text,/Everything is unlocked/);
});
test('management repeated taps are excluded and matching lock releases after failure',async()=>{
 const h=hookHarness({summary:pro});await h.flush();const gate=deferred();let calls=0;
 h.api.openSubscriptionManagement=async(owner,valid)=>{calls++;assert.equal(owner,'owner-a');assert.equal(valid(),true);await gate.promise;};
 const work=h.result.manage();h.render();assert.equal(h.result.managing,true);await h.result.manage();assert.equal(calls,1);
 gate.reject(Error('offline'));await work;h.render();assert.equal(h.result.managing,false);assert.match(h.result.error,/open subscription management/);
 h.api.openSubscriptionManagement=async()=>{calls++;};await h.result.manage();h.render();assert.equal(calls,2);assert.equal(h.result.managing,false);h.unmount();
});
for(const mode of ['switch','unmount'])test(`management ignores late failure after ${mode}`,async()=>{
 const h=hookHarness({summary:pro});await h.flush();const gate=deferred();let valid;
 h.api.openSubscriptionManagement=async(owner,check)=>{valid=check;await gate.promise;};const work=h.result.manage();
 if(mode==='switch'){h.switch('owner-b');await h.flush();}else h.unmount();
 assert.equal(valid(),false);gate.reject(Error('late management failure'));await work;
 if(mode==='switch'){h.render();assert.equal(h.result.error,null);assert.equal(h.result.managing,false);h.unmount();}
});
test('management is blocked during a purchase operation',async()=>{
 const h=hookHarness();await h.flush();const gate=deferred();let manages=0;h.iap.requestPurchase=()=>gate.promise;h.api.openSubscriptionManagement=async()=>manages++;
 const purchase=h.result.purchase('monthly');await tick();await h.result.manage();assert.equal(manages,0);gate.resolve();await purchase;h.unmount();
});
for(const url of ['https://billing.stripe.com/p/session/mock'])test(`management opens unchanged provider URL: ${url}`,async()=>{
 const h=serviceHarness();h.payload={url};await h.api.openSubscriptionManagement('owner-a',()=>true);assert.deepEqual(h.opened,[url]);assert.match(h.requests[0][0],/native-subscriptions\/manage$/);
});
test('management does not open URL after account switch during HTTP',async()=>{
 const h=serviceHarness();h.payload={then(resolve){h.owner='owner-b';resolve({url:'https://apps.apple.com/account/subscriptions'});}};
 await assert.rejects(h.api.openSubscriptionManagement('owner-a',()=>true),/account changed/);assert.equal(h.opened.length,0);
});
for(const mode of ['switch','unmount'])test(`management checks ${mode} after URL capability check`,async()=>{
 const h=serviceHarness();h.payload={url:'https://billing.stripe.com/p/session/mock'};let live=true;
 h.capability=async()=>{if(mode==='switch')h.owner='owner-b';else live=false;return true;};
 await assert.rejects(h.api.openSubscriptionManagement('owner-a',()=>live),/account changed/);assert.equal(h.opened.length,0);
});
test('membership Manage button reflects progress without a second action',()=>{
 const h=screen({status:pro,managing:true});const buttons=h.nodes.filter(n=>n.type==='Pressable'&&['Manage subscription','Opening…'].includes(n.props.accessibilityLabel));assert.equal(buttons.length,1);assert.equal(buttons[0].props.accessibilityState.busy,true);assert.equal(buttons[0].props.disabled,true);
});

test('invalid and missing period-end dates are omitted, not normalised into billing dates',()=>{
 for(const date of [null,undefined,'invalid','123','2027-02-30T00:00:00Z']) assert.doesNotMatch(screen({status:{...pro,currentPeriodEnd:date}}).text,/Current period ends/);
});
test('unsupported URL and offline management settle safely without opening a provider',async()=>{
 const service=serviceHarness();service.payload={url:'https://billing.stripe.com/p/session/mock'};service.capability=async()=>false;
 await assert.rejects(service.api.openSubscriptionManagement('owner-a',()=>true),/open subscription management/);assert.equal(service.opened.length,0);
 const h=hookHarness({summary:pro,offline:true});await h.flush();let calls=0;h.api.openSubscriptionManagement=async()=>calls++;await h.result.manage();h.render();assert.equal(calls,0);assert.equal(h.result.managing,false);h.unmount();
});


for (const action of ['purchase', 'restore']) test(`pending management blocks ${action} before rerender and releases afterwards`, async () => {
  const h = hookHarness(); await h.flush();
  const gate = deferred(); let restoreCalls = 0;
  h.api.openSubscriptionManagement = () => gate.promise;
  h.iap.getAvailablePurchases = async () => { restoreCalls++; return []; };
  const managing = h.result.manage();
  // Intentionally use the old render: exclusion must be synchronous.
  await h.result.purchase('monthly'); await h.result.restore();
  assert.equal(h.prepares.length, 0); assert.equal(h.requests.length, 0); assert.equal(restoreCalls, 0);
  gate.resolve(); await managing;
  if (action === 'purchase') {
    await h.result.purchase('monthly'); assert.equal(h.prepares.length, 1); assert.equal(h.requests.length, 1);
  } else {
    await h.result.restore(); assert.equal(restoreCalls, 1);
  }
  h.unmount();
});

test('period-end display uses UTC across device timezones and midnight boundaries', () => {
  const previous = process.env.TZ;
  try {
    for (const zone of ['UTC', 'Europe/London', 'America/Los_Angeles', 'Pacific/Auckland']) {
      process.env.TZ = zone;
      for (const [timestamp, expected] of [
        ['2027-01-01T00:30:00Z', '1 January 2027'],
        ['2027-07-01T23:30:00Z', '1 July 2027'],
        ['2027-07-02T00:30:00+01:00', '1 July 2027'],
        ['2026-12-31T23:30:00-08:00', '1 January 2027'],
      ]) {
        const rendered = screen({ status: { ...pro, currentPeriodEnd: timestamp } });
        assert.ok(rendered.text.includes(expected), `${zone}: ${timestamp}`);
        assert.match(rendered.text, /Current period ends/);
      }
      for (const timestamp of ['invalid', '2027-02-30T00:00:00Z']) {
        assert.doesNotMatch(screen({ status: { ...pro, currentPeriodEnd: timestamp } }).text, /Current period ends/);
      }
    }
  } finally {
    if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous;
  }
});


test('unified paywall keeps crown, checklist before plans, store prices and right-side radios', () => {
  const h = screen({ products: [
    { plan: 'annual', displayPrice: 'CAD 81.23', trialEligibility: 'eligible', hasSevenDayTrial: true },
    { plan: 'monthly', displayPrice: 'CAD 9.87', trialEligibility: 'ineligible' },
  ] });
  assert.equal(h.nodes.filter(n => n.type === 'Icon' && n.props.name === 'crown').length, 1);
  const title = h.nodes.findIndex(n => n.type === 'Text' && n.children.includes('Unlock the\nfull experience'));
  const benefit = h.nodes.findIndex(n => n.type === 'Text' && n.children.includes('Understand what is shaping your Mind, Body and Bond scores'));
  const radios = h.nodes.filter(n => n.props.accessibilityRole === 'radio');
  assert.equal(radios.length, 2);
  assert.ok(title < benefit && benefit < h.nodes.indexOf(radios[0]));
  assert.match(JSON.stringify(radios[0].children[0]), /Annual|CAD 81.23/);
  assert.match(JSON.stringify(radios[1].children[0]), /CAD 9.87/);
  for (const radio of radios) assert.match(radio.children[1].props.className, /rounded-full/);
  assert.equal(radios[0].props.accessibilityState.checked, true);
  assert.doesNotMatch(h.text, /Save 28|59.99|Guided mind|Early access/);
  h.nodes.find(n => n.props.accessibilityLabel === 'Start my 7-day free trial').props.onPress();
  assert.deepEqual(h.actions, ['purchase']);
});

test('unified paid, trial and manual cards use verified rows and outlined management', () => {
  for (const status of [pro, { ...pro, status: 'trialing' }, { ...pro, primaryProvider: 'manual' }]) {
    const h = screen({ status });
    assert.equal(h.nodes.filter(n => n.type === 'Icon' && n.props.name === 'crown').length, 1);
    assert.ok(h.nodes.some(n => n.type === 'Text' && n.children.includes(status.status === 'trialing' ? 'Trial active' : 'Membership active')));
    const manage = h.nodes.filter(n => n.props.accessibilityLabel === 'Manage subscription');
    if (status.primaryProvider === 'manual') {
      assert.equal(manage.length, 0);
      assert.match(h.text, /Access type/);
      assert.doesNotMatch(h.text, /Current period ends|Billed through|Annual|Monthly/);
    } else {
      assert.equal(manage.length, 1);
      // Rings stage 1: management is the secondary (raised, non-lime) action rather than an outline.
      assert.match(manage[0].props.className, /bg-surface-raised/);
      assert.doesNotMatch(manage[0].props.className, /bg-lime/);
      manage[0].props.onPress(); assert.deepEqual(h.actions, ['manage']);
      assert.match(h.text, /Current period ends/);
    }
    assert.doesNotMatch(h.text, /Renews on|Trial ends|won.t be charged|Start 7-day|START MY 7-DAY|Start my 7-day|trial ends|first payment/);
  }
});

test('compact footer preserves restore, policy destinations and Free paywall dismissal', () => {
  for (const status of [free, pro, { ...pro, status: 'trialing' }, { ...pro, primaryProvider: 'manual' }, null]) {
    const h = screen({ status });
    const close = h.nodes.filter(n => n.props.accessibilityLabel === 'Close membership');
    assert.equal(close.length, 1);
    assert.ok(!h.nodes.some(n => n.type === 'Text' && n.children.includes('Back')));
    const dismiss = h.nodes.filter(n => n.type === 'Pressable' && JSON.stringify(n.children).includes('Not now'));
    assert.equal(dismiss.length, status?.isPro === false ? 1 : 0);
    if (dismiss.length) {
      dismiss[0].props.onPress();
      assert.deepEqual(h.actions, ['back']);
      h.actions.length = 0;
    }
    close[0].props.onPress(); assert.deepEqual(h.actions, ['back']);
    const links = h.nodes.filter(n =>
      n.props.accessibilityRole === 'link' &&
      JSON.stringify(n.children).match(/"(Terms|Privacy)"/)
    );
    assert.equal(links.length, 2);
    links.forEach(n => n.props.onPress());
    assert.deepEqual(h.actions, ['back', 'TermsPrivacy', 'TermsPrivacy']);
  }
  const h = screen();
  h.nodes.find(n => n.type === 'Pressable' && JSON.stringify(n.children).includes('Restore purchases')).props.onPress();
  assert.deepEqual(h.actions, ['restore']);
});


test('restore errors remain visible without automatic dismissal', async () => {
  const h = hookHarness({ supported: false });
  await h.flush();
  await h.result.restore();
  await h.flush();

  const error = h.result.actionError;
  assert.ok(error);
  h.advance(60000);
  h.render();

  assert.equal(h.result.actionError, error);
  assert.equal(h.result.status.isPro, false);
  h.unmount();
});

test('persistent action errors preserve independent status errors', async () => {
  const h = hookHarness();
  await h.flush();

  h.api.loadNativeSubscriptionStatus = async () => {
    throw Error('status failed');
  };
  await h.result.refreshStatus().catch(() => {});
  await h.flush();

  h.iap.getAvailablePurchases = async () => {
    throw Error('restore failed');
  };
  await h.result.restore();
  await h.flush();

  const actionError = h.result.actionError;
  const statusError = h.result.statusError;
  assert.ok(actionError);
  assert.ok(statusError);

  h.advance(60000);
  h.render();
  assert.equal(h.result.actionError, actionError);
  assert.equal(h.result.statusError, statusError);
  h.unmount();
});

test('successful restore clears previous action failure', async () => {
  const h = hookHarness();
  await h.flush();

  h.iap.getAvailablePurchases = async () => {
    throw Error('restore failed');
  };
  await h.result.restore();
  await h.flush();
  assert.ok(h.result.actionError);

  h.iap.getAvailablePurchases = async () => [];
  await h.result.restore();
  await h.flush();
  assert.equal(h.result.actionError, null);
  h.unmount();
});

test('persistent errors never cross account boundaries', async () => {
  const h = hookHarness();
  await h.flush();

  h.iap.getAvailablePurchases = async () => {
    throw Error('restore failed');
  };
  await h.result.restore();
  await h.flush();
  assert.ok(h.result.actionError);

  h.switch('owner-b');
  await h.flush();
  assert.equal(h.result.actionError, null);
  h.unmount();
});

test('unmount leaves no action error dismissal timer', async () => {
  const h = hookHarness({ supported: false });
  await h.flush();
  await h.result.restore();
  await h.flush();
  assert.ok(h.result.actionError);
  h.unmount();
  assert.equal(h.timers.size, 0);
});

test('selected Apple management sends the owned subscription ID and opens the native sheet', async()=>{
 const h=serviceHarness();h.payload={url:'https://apps.apple.com/account/subscriptions'};
 assert.equal(await h.api.openSubscriptionManagement('owner-a',()=>true,'sub-a'),'native');
 assert.equal(JSON.parse(h.requests[0][1].body).subscriptionId,'sub-a');
 assert.equal(h.nativeOpened,1);
 assert.equal(h.opened.length,0);
});
test('provider return refresh needs both canonical status and details; failures retain access',async()=>{
 const h=hookHarness({summary:pro});await h.flush();let reads=0;
 h.api.loadNativeMembership=async()=>{reads++;return [];};
 await h.result.manage('sub-a');h.render();assert.equal(h.result.returnState,'pending');assert.equal(reads,0);
 h.resume('background');h.resume('active');await h.flush();assert.equal(reads,1);assert.equal(h.result.returnState,'refreshed');
 h.api.loadNativeMembership=async()=>{throw Error('offline');};await h.result.manage('sub-a');h.resume('background');h.resume('active');await h.flush();
 assert.equal(h.result.returnState,'unknown');assert.equal(h.result.status.isPro,true);h.unmount();
});
test('late membership read cannot cross accounts or replace newer results', async () => {
  const h = hookHarness({summary: pro});
  await h.flush();

  const gate = deferred();
  h.api.loadNativeMembership = owner =>
    owner === 'owner-a' ? gate.promise : Promise.resolve([{id:'new-account'}]);

  const old = h.result.refreshMembership();
  h.switch('owner-b');
  await h.flush();

  assert.deepEqual(h.result.memberships, [{id:'new-account'}]);

  gate.resolve([{id:'old'}]);
  await old;
  await h.flush();

  assert.deepEqual(h.result.memberships, [{id:'new-account'}]);

  const olderGate = deferred();
  h.api.loadNativeMembership = () => olderGate.promise;
  const older = h.result.refreshMembership();

  h.api.loadNativeMembership = async () => [{id:'latest'}];
  await h.result.refreshMembership();
  h.render();

  olderGate.resolve([{id:'outdated'}]);
  await older;
  h.render();

  assert.deepEqual(h.result.memberships, [{id:'latest'}]);
  h.unmount();
});
test('manual and unknown membership never show a cancellation entry',()=>{
 for(const status of [null,{...pro,primaryProvider:'manual',activeProviders:[]},{...pro,primaryProvider:null,activeProviders:[]},{...pro,primaryProvider:'stripe',activeProviders:['stripe']},free])assert.ok(!screen({status}).nodes.some(n=>n.props.accessibilityLabel==='Cancel subscription'));
 for(const status of [pro,{...pro,status:'trialing'}])assert.ok(screen({status}).nodes.some(n=>n.props.accessibilityLabel==='Cancel subscription'));
});

test('explicit retry after failed provider-return read refreshes both sources and settles confirmation',async()=>{
 const h=hookHarness({summary:pro});await h.flush();let statusReads=0;
 h.api.loadNativeSubscriptionStatus=async()=>{statusReads++;return pro;};
 h.api.loadNativeMembership=async()=>{throw Error('offline');};await h.result.manage('sub-a');h.resume('background');h.resume('active');await h.flush();assert.equal(h.result.returnState,'unknown');
 h.api.loadNativeMembership=async()=>[];await h.result.retryMembership();h.render();assert.equal(h.result.returnState,'refreshed');assert.equal(statusReads,2);h.unmount();
});

test('a slower old return refresh cannot replace a newer confirmation',async()=>{
 const h=hookHarness({summary:pro});await h.flush();const gate=deferred();h.api.loadNativeMembership=()=>gate.promise;
 await h.result.manage('sub-a');h.resume('background');h.resume('active');await tick();
 h.api.loadNativeMembership=async()=>[];await h.result.retryMembership();h.render();assert.equal(h.result.returnState,'refreshed');
 gate.reject(Error('old response'));await h.flush();assert.equal(h.result.returnState,'refreshed');h.unmount();
});

const scheduledMembership={id:'sub-a',provider:'apple',plan:'monthly',status:'active',currentPeriodEnd:'2099-01-01T00:00:00Z',canCancel:true,cancellation:{state:'scheduled',end:'2099-01-01T00:00:00Z'}};
test('dedicated scheduled presentation requires current Apple evidence after authoritative refresh',()=>{
 const props={status:pro,managedId:'sub-a',memberships:[scheduledMembership],returnState:'refreshed'};
 const h=screen(props);assert.ok(h.nodes.some(n=>n.type==='Text'&&n.children.includes('Cancellation\nScheduled')));assert.match(h.text,/Access ends/);assert.doesNotMatch(h.text,/Thanks for|Membership active/);
 h.nodes.find(n=>n.props.accessibilityLabel==='Go back').props.onPress();assert.deepEqual(h.actions,['back']);
 h.nodes.find(n=>n.props.accessibilityLabel==='Manage subscription').props.onPress();assert.deepEqual(h.actions,['back','manage']);
 for(const patch of [{status:null},{status:free},{memberships:[{...scheduledMembership,provider:'stripe'}]},{memberships:[{...scheduledMembership,cancellation:{state:'unknown',end:null}}]},{memberships:[{...scheduledMembership,status:'revoked'}]},{memberships:[{...scheduledMembership,currentPeriodEnd:'2000-01-01T00:00:00Z'}]}]){
  const rendered=screen({...props,...patch});assert.ok(!rendered.nodes.some(n=>n.type==='Text'&&n.children.includes('Cancellation\nScheduled')));
 }
});
test('scheduled Apple state omits an unknown end and never claims future unverified access',()=>{
 const h=screen({status:pro,managedId:'sub-a',memberships:[{...scheduledMembership,cancellation:{state:'scheduled',end:null}}],returnState:'refreshed'});
 assert.match(h.text,/Apple has confirmed/);assert.doesNotMatch(h.text,/Access ends|until this date/);
});

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const annualTrialPlan = { plan: 'annual', productId: annual, displayPrice: 'GBP 49.99', hasSevenDayTrial: true, trialEligibility: 'eligible' };
/** Runs fn with the process timezone pinned, restoring the original afterwards. */
function inTimeZone(zone, fn) {
  const original = process.env.TZ;
  process.env.TZ = zone;
  try { return fn(); } finally { if (original === undefined) delete process.env.TZ; else process.env.TZ = original; }
}
/** Independent oracle: the store's end instant rendered in an explicit IANA zone. */
const storeEndDate = (zone, at) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, day: 'numeric', month: 'long', year: 'numeric' })
  .format(new Date(at + WEEK_MS));

test('trial disclosure uses the verified seven-day offer, store price and the store trial duration', () => {
  const { trialDisclosure, TRIAL_DAYS, TRIAL_DURATION_MS } = serviceHarness().api;
  assert.equal(TRIAL_DAYS, 7); assert.equal(TRIAL_DURATION_MS, WEEK_MS);
  inTimeZone('Europe/London', () => {
    const now = new Date('2026-11-23T12:00:00Z');
    const terms = trialDisclosure(annualTrialPlan, now);
    assert.equal(terms.trialEndsAt, '2026-11-30T12:00:00.000Z');
    assert.equal(terms.trialEndsOn, '30 November 2026'); assert.equal(terms.firstPaymentOn, '30 November 2026');
    assert.equal(terms.price, 'GBP 49.99'); assert.equal(terms.period, 'year');
    const monthlyTerms = trialDisclosure({ ...annualTrialPlan, plan: 'monthly', productId: monthly, displayPrice: ' GBP 6.99 ' }, now);
    assert.equal(monthlyTerms.price, 'GBP 6.99'); assert.equal(monthlyTerms.period, 'month');
    assert.equal(trialDisclosure(annualTrialPlan, new Date('2026-12-28T23:30:00Z')).trialEndsOn, '4 January 2027');
  });
});

test('trial end date follows the store instant across UK and international clock changes', () => {
  const { trialDisclosure } = serviceHarness().api;
  const cases = [
    // [zone, purchase instant, expected device-local end date]
    ['Europe/London', '2026-10-21T23:30:00Z', '28 October 2026'], // 00:30 BST; ends 23:30 GMT after clocks go back
    ['Europe/London', '2026-03-27T23:30:00Z', '4 April 2026'], // 23:30 GMT; ends 00:30 BST after clocks go forward
    ['Europe/London', '2026-11-23T23:59:59Z', '30 November 2026'],
    ['Europe/London', '2026-11-24T00:00:00Z', '1 December 2026'],
    ['America/New_York', '2026-10-29T04:30:00Z', '4 November 2026'], // 00:30 EDT
    ['Australia/Sydney', '2026-03-31T13:30:00Z', '7 April 2026'], // 00:30 AEDT
    ['Australia/Sydney', '2026-09-30T13:30:00Z', '8 October 2026'], // 23:30 AEST
    ['UTC', '2026-11-23T23:59:59Z', '30 November 2026'],
  ];
  for (const [zone, at, expected] of cases) inTimeZone(zone, () => {
    const terms = trialDisclosure(annualTrialPlan, new Date(at));
    assert.equal(terms.trialEndsOn, expected, `${zone} ${at}`);
    assert.equal(terms.firstPaymentOn, expected, `${zone} ${at}`);
    assert.equal(Date.parse(terms.trialEndsAt) - Date.parse(at), WEEK_MS);
  });
});

test('every half hour through clock-change weeks matches the store end instant and expires at the right moment', () => {
  const { trialDisclosure } = serviceHarness().api;
  const windows = [
    ['Europe/London', '2026-10-18T00:00:00Z'], ['Europe/London', '2026-03-22T00:00:00Z'],
    ['America/New_York', '2026-10-25T00:00:00Z'], ['America/New_York', '2026-03-01T00:00:00Z'],
    ['Australia/Sydney', '2026-03-29T00:00:00Z'], ['Australia/Sydney', '2026-09-27T00:00:00Z'],
  ];
  for (const [zone, from] of windows) inTimeZone(zone, () => {
    const start = Date.parse(from);
    for (let at = start; at < start + 2 * WEEK_MS; at += 30 * 60 * 1000) {
      const terms = trialDisclosure(annualTrialPlan, new Date(at));
      const label = `${zone} ${new Date(at).toISOString()}`;
      assert.equal(terms.trialEndsOn, storeEndDate(zone, at), label);
      assert.ok(terms.validUntil > at, `${label} validity in the future`);
      // Still correct just before validUntil, and the next date from validUntil onwards.
      assert.equal(trialDisclosure(annualTrialPlan, new Date(terms.validUntil - 1)).trialEndsOn, terms.trialEndsOn, label);
      const next = trialDisclosure(annualTrialPlan, new Date(terms.validUntil)).trialEndsOn;
      assert.notEqual(next, terms.trialEndsOn, label);
      assert.equal(next, storeEndDate(zone, terms.validUntil), label);
    }
  });
});

test('paywall recalculates trial dates when they expire and when the app returns to the foreground', () => {
  const effects = [], timers = [], cleared = [], listeners = [];
  let renders = 0;
  const appState = { addEventListener: (event, fn) => { listeners.push([event, fn]); return { remove: () => listeners.push(['removed']) }; } };
  const h = screen({}, {
    appState,
    react: { useEffect: (fn, deps) => effects.push({ fn, deps }), useReducer: (_reducer, initial) => [initial, () => { renders += 1; }] },
    globals: { setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout: (id) => cleared.push(id) },
  });
  assert.match(h.text, /Your trial ends on/);
  const trialEffect = effects.find(({ deps }) => Array.isArray(deps) && deps.length === 1 && typeof deps[0] === 'number');
  assert.ok(trialEffect, 'trial date effect is registered with its expiry');
  const before = Date.now();
  const cleanup = trialEffect.fn();
  assert.equal(timers.length, 1);
  const expectedDelay = trialEffect.deps[0] - before + 1000;
  assert.ok(Math.abs(timers[0].ms - expectedDelay) < 1000, `delay ${timers[0].ms} vs ${expectedDelay}`);
  assert.ok(timers[0].ms > 0 && timers[0].ms <= 26 * 60 * 60 * 1000);
  timers[0].fn(); assert.equal(renders, 1);
  const change = listeners.find(([event]) => event === 'change')[1];
  change('background'); assert.equal(renders, 1);
  change('active'); assert.equal(renders, 2);
  cleanup();
  assert.deepEqual(cleared, [1]); assert.ok(listeners.some(([event]) => event === 'removed'));
  // No verified trial: the effect schedules no timer or listener.
  const idle = [];
  screen({ products: [{ plan: 'annual', displayPrice: 'GBP 49.99', trialEligibility: 'ineligible', hasSevenDayTrial: true }] },
    { appState, react: { useEffect: (fn, deps) => idle.push({ fn, deps }) } });
  const idleEffect = idle.find(({ deps }) => Array.isArray(deps) && deps.length === 1 && deps[0] === null);
  assert.ok(idleEffect);
  const count = timers.length;
  assert.equal(idleEffect.fn(), undefined); assert.equal(timers.length, count);
});

test('trial disclosure is withheld unless eligibility, offer and price are all verified', () => {
  const { trialDisclosure } = serviceHarness().api;
  const base = { plan: 'annual', productId: annual, displayPrice: 'GBP 49.99', hasSevenDayTrial: true, trialEligibility: 'eligible' };
  const now = new Date(2026, 10, 23);
  for (const patch of [{ trialEligibility: 'ineligible' }, { trialEligibility: 'unknown' }, { hasSevenDayTrial: false },
    { displayPrice: '' }, { displayPrice: '   ' }]) assert.equal(trialDisclosure({ ...base, ...patch }, now), null, JSON.stringify(patch));
  assert.equal(trialDisclosure(undefined, now), null);
  assert.equal(trialDisclosure(null, now), null);
  assert.equal(trialDisclosure(base, new Date(Number.NaN)), null);
});

test('paywall shows trial dates only for an eligible verified offer and never for paid, unknown or Pro states', () => {
  const offerless = screen({ products: [{ plan: 'annual', displayPrice: 'GBP 49.99', trialEligibility: 'eligible', hasSevenDayTrial: false }] });
  assert.doesNotMatch(offerless.text, /trial ends|first payment/);
  const ineligible = screen({ products: [{ plan: 'annual', displayPrice: 'GBP 49.99', trialEligibility: 'ineligible', hasSevenDayTrial: true }] });
  assert.match(ineligible.text, /Subscribe/); assert.doesNotMatch(ineligible.text, /trial ends|first payment|START MY 7-DAY/);
  for (const status of [pro, { ...pro, status: 'trialing' }, { ...pro, primaryProvider: 'manual' }]) {
    assert.doesNotMatch(screen({ status }).text, /trial ends|first payment|START MY 7-DAY/);
  }
  const signedOutPrices = screen({ status: null, statusError: 'Could not verify access' });
  assert.doesNotMatch(signedOutPrices.text, /trial ends|first payment/);
});

test('a stalled status check ends with a truthful, retryable error instead of an endless skeleton', async () => {
  const h = serviceHarness();
  let signal;
  const api = load('lib/nativeSubscriptions.ts', {
    'react-native': { Platform: { OS: 'ios' }, Linking: { canOpenURL: async () => true, openURL: async () => {} } },
    'expo-constants': { default: { appOwnership: 'standalone' } },
    './supabase': { supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 't', user: { id: 'owner-a' } } }, error: null }) } } },
  }, { process: { env: {} }, AbortController, clearTimeout,
    setTimeout: (fn, ms) => { assert.equal(ms, 15000); queueMicrotask(fn); return 1; },
    fetch: (_url, init) => new Promise((_, reject) => { signal = init.signal; init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))); }) });
  await assert.rejects(api.loadNativeSubscriptionStatus('owner-a'), (error) => error.code === 'timeout' && /taking longer than usual/.test(error.message));
  assert.equal(signal.aborted, true);
  // Purchase verification never gets a client-side timeout.
  const src = read('lib/nativeSubscriptions.ts');
  assert.match(src, /`\/api\/native-subscriptions\/verify\/\$\{provider\}`,[\s\S]*?expectedOwner,\s*\);/);
  assert.match(src, /includeFreeze \? '\/api\/native-subscriptions\/status' : '\/api\/native-subscriptions\/status\?includeFreeze=false',\s*undefined, expectedOwner, SUBSCRIPTION_READ_TIMEOUT_MS,\s*\)/);
  void h;
});

test('known Free status shows plan rows at once, with a placeholder only for prices still loading', () => {
  const h = screen({ status: free, catalogLoading: true, products: [] });
  assert.match(h.text, /Annual/); assert.match(h.text, /Monthly/);
  assert.ok(h.nodes.filter((n) => n.type === 'skeleton/SkeletonBlock').length >= 2, 'price placeholders while the store catalogue loads');
});


test('Apple management opens the native sheet instead of an external URL', async () => {
  const h = serviceHarness();
  h.payload = { url: 'https://apps.apple.com/account/subscriptions' };
  assert.equal(await h.api.openSubscriptionManagement('owner-a', () => true), 'native');
  assert.equal(h.nativeOpened, 1);
  assert.equal(h.opened.length, 0);
});

for (const mode of ['switch', 'unmount']) {
  test(`native Apple management checks ${mode} after initialization`, async () => {
    const h = serviceHarness();
    h.payload = { url: 'https://apps.apple.com/account/subscriptions' };
    let live = true;
    h.nativeInit = async () => {
      if (mode === 'switch') h.owner = 'owner-b';
      else live = false;
      return true;
    };
    await assert.rejects(
      h.api.openSubscriptionManagement('owner-a', () => live),
      /account changed/
    );
    assert.equal(h.nativeOpened, 0);
    assert.equal(h.opened.length, 0);
  });
}

test('native management refreshes canonical status and membership without AppState handoff', async () => {
  const h = hookHarness({ summary: pro });
  await h.flush();
  let statusReads = 0, membershipReads = 0;
  h.api.loadNativeSubscriptionStatus = async () => {
    statusReads++;
    return pro;
  };
  h.api.loadNativeMembership = async () => {
    membershipReads++;
    return [scheduledMembership];
  };
  h.api.openSubscriptionManagement = async () => 'native';
  assert.equal(await h.result.manage('sub-a'), true);
  await h.flush();
  assert.equal(statusReads, 1);
  assert.equal(membershipReads, 1);
  assert.equal(h.result.returnState, 'refreshed');
  assert.equal(h.result.status.isPro, true);
  h.unmount();
});

test('verified scheduled cancellation is visible on reopening the Pro screen', () => {
  const h = screen({
    status: pro,
    memberships: [scheduledMembership],
    returnState: 'idle',
  });
  assert.ok(h.nodes.some(n => n.type === 'Text' &&
    n.children.includes('Cancellation\nScheduled')));
});

test('scheduled cancellation cannot replace the full membership screen during provider overlap', () => {
  const h = screen({
    status: { ...pro, activeProviders: ['apple', 'stripe'] },
    memberships: [scheduledMembership],
    returnState: 'refreshed',
    managedId: 'sub-a',
  });
  assert.ok(!h.nodes.some(n => n.type === 'Text' &&
    n.children.includes('Cancellation\nScheduled')));
  assert.match(h.text, /Another active subscription may exist/);
});

test('subscription snapshot is isolated by account and cleared on logout', () => {
  const api = serviceHarness().api;
  api.rememberSubscriptionStatus('owner-a', free);
  assert.equal(api.getVerifiedSubscriptionSnapshot('owner-a').isPro, false);
  assert.equal(api.getVerifiedSubscriptionSnapshot('owner-b'), null);
  assert.equal(api.getVerifiedSubscriptionSnapshot(undefined), null);
  api.clearSubscriptionSnapshot();
  assert.equal(api.getVerifiedSubscriptionSnapshot('owner-a'), null);
});

test('expired subscription snapshots are not reused', () => {
  const api = serviceHarness().api;
  api.rememberSubscriptionStatus('owner-a', {
    ...pro, currentPeriodEnd: '2000-01-01T00:00:00Z'
  });
  assert.equal(api.getVerifiedSubscriptionSnapshot('owner-a'), null);
});

test('older subscription response cannot replace a newer verified snapshot', () => {
  const api = serviceHarness().api;
  const generation = api.beginSubscriptionSnapshotRead();
  api.rememberSubscriptionStatus('owner-a', free);
  api.rememberSubscriptionStatus('owner-a', pro, generation);
  assert.equal(api.getVerifiedSubscriptionSnapshot('owner-a').isPro, false);
});

test('outstanding snapshot read cannot repopulate cache after logout', () => {
  const api = serviceHarness().api;
  const generation = api.beginSubscriptionSnapshotRead();
  api.clearSubscriptionSnapshot();
  api.rememberSubscriptionStatus('owner-a', pro, generation);
  assert.equal(api.getVerifiedSubscriptionSnapshot('owner-a'), null);
});

test('temporary subscription timeout automatically retries once', async () => {
  const h = hookHarness();
  await h.flush();
  let calls = 0;
  h.api.loadNativeSubscriptionStatus = async () => {
    calls++;
    if (calls === 1) {
      throw new h.api.NativeSubscriptionError('Temporary timeout', 'timeout');
    }
    return free;
  };
  const work = h.result.retry();
  await tick();
  h.advance(1000);
  await work;
  await h.flush();
  assert.equal(calls, 2);
  assert.equal(h.result.statusError, null);
  assert.equal(h.result.status.isPro, false);
  h.unmount();
});

test('uncertain subscription status removes the purchase CTA and offers retry', () => {
  const h = screen({ statusError: 'Status unavailable' });
  const button = h.nodes.find(n =>
    n.props?.accessibilityLabel === 'Start my 7-day free trial');
  assert.equal(button,undefined);
  h.nodes.find(n=>n.props.accessibilityLabel==='Try again').props.onPress();
  assert.deepEqual(h.actions,['retry']);
  assert.doesNotMatch(h.text, /"Retry"/);
});


test('verified cancellation remains visible during background refresh', () => {
  for (const patch of [
    {returnState:'pending', managing:true},
    {returnState:'unknown'},
    {membershipLoading:true},
    {statusLoading:true},
    {membershipError:'Unavailable'},
    {statusError:'Unavailable'},
  ]) {
    const h = screen({
      status:pro,
      memberships:[scheduledMembership],
      ...patch,
    });

    assert.ok(h.nodes.some(n => n.type === 'Text' &&
      n.children.includes('Cancellation\nScheduled')));
    assert.doesNotMatch(h.text, /Membership active/);
  }
});

test('initial Apple membership verification never flashes active Pro content', () => {
  const h = screen({
    status:pro,
    memberships:null,
    membershipLoading:true,
    catalogLoading:true,
  });

  assert.ok(h.nodes.some(n =>
    n.props.accessibilityLabel === 'Loading your subscription'));
  assert.doesNotMatch(h.text, /Membership active/);
  assert.doesNotMatch(h.text, /Cancellation Scheduled/);
});

test('Apple membership failure does not display an unverified cancellation state', () => {
  const h = screen({
    status:pro,
    memberships:null,
    membershipLoading:false,
    membershipError:'Unavailable',
  });

  assert.doesNotMatch(h.text, /Membership active/);
  assert.match(h.text, /membership details are temporarily unavailable/);
});

test('Apple Pro membership details automatically load on account entry', async () => {
  const h = hookHarness({summary:pro});
  const owners = [];

  h.api.loadNativeMembership = async owner => {
    owners.push(owner);
    return [scheduledMembership];
  };

  await h.flush();

  assert.deepEqual(owners, ['owner-a']);
  assert.deepEqual(h.result.memberships, [scheduledMembership]);
  h.unmount();
});


test('ownership conflict remains visible without granting Pro', async () => {
  const h = hookHarness();
  await h.flush();

  h.api.verifyNativePurchase = async () => {
    throw new h.api.NativeSubscriptionError(
      'Subscription already linked', 'already_linked'
    );
  };

  await h.result.purchase('monthly');
  h.update(receipt());
  await h.flush();

  assert.match(h.result.actionError, /another Dad Health account/);
  assert.equal(h.result.status.isPro, false);
  assert.equal(h.finishes.length, 0);

  h.advance(60000);
  h.render();
  assert.match(h.result.actionError, /another Dad Health account/);
  h.unmount();
});

test('restore explains ownership conflict without granting access', async () => {
  const h = hookHarness();
  await h.flush();
  h.available = [receipt()];

  h.api.verifyNativePurchase = async () => {
    throw new h.api.NativeSubscriptionError(
      'Subscription already linked', 'already_linked'
    );
  };

  await h.result.restore();
  await h.flush();

  assert.match(h.result.actionError, /another Dad Health account/);
  assert.equal(h.result.status.isPro, false);
  assert.equal(h.finishes.length, 0);
  h.unmount();
});

for (const mode of ['purchase', 'restore']) {
  test('verified ' + mode + ' automatically loads Apple membership', async () => {
    const h = hookHarness();
    const owners = [];
    await h.flush();

    h.api.loadNativeMembership = async owner => {
      owners.push(owner);
      return [scheduledMembership];
    };

    if (mode === 'purchase') {
      await h.result.purchase('monthly');
      h.update(receipt());
    } else {
      h.available = [receipt()];
      await h.result.restore();
    }

    await h.flush();
    assert.equal(h.result.status.isPro, true);
    assert.ok(owners.length > 0);
    assert.ok(owners.every(owner => owner === 'owner-a'));
    assert.deepEqual(h.result.memberships, [scheduledMembership]);
    h.unmount();
  });
}

test('subscription screens do not render loading circles', () => {
  for (const path of [
    'screens/subscreens/ProSubscriptionScreen.tsx',
    'components/subscriptions/CancellationFlow.tsx',
  ]) {
    assert.doesNotMatch(read(path), /ActivityIndicator/);
  }
});


test('empty native catalogue reports unavailable subscription options', async () => {
  const h = hookHarness({ catalog: [] });
  await h.flush();

  assert.equal(h.result.catalogLoading, false);
  assert.equal(h.result.storeAvailable, false);
  assert.equal(h.result.status.isPro, false);
  assert.ok(h.result.catalogError);

  h.unmount();
});

test('failed catalogue offers contextual recovery without purchasing', () => {
  const h = screen({
    products: [],
    storeAvailable: false,
    catalogError: 'Store unavailable',
  });

  const recovery = h.nodes.find(n =>
    n.type === 'Pressable' &&
    n.props.accessibilityLabel === 'Reload subscription options');

  assert.ok(recovery);
  recovery.props.onPress();
  assert.deepEqual(h.actions, ['retry']);
});

test('unknown eligibility offers recovery without promising a trial', () => {
  const h = screen({
    products: [{
      plan: 'annual',
      displayPrice: 'GBP 49.99',
      trialEligibility: 'unknown',
    }],
  });

  assert.ok(h.nodes.some(n =>
    n.props?.accessibilityLabel === 'Reload subscription options'));

  assert.ok(!h.nodes.some(n =>
    ['Start my 7-day free trial', 'Subscribe']
      .includes(n.props?.accessibilityLabel)));
});

test('stalled catalogue fetch settles without publishing late products', async () => {
  const h = hookHarness();
  await h.flush();

  const gate = deferred();
  h.iap.fetchProducts = () => gate.promise;

  const work = h.result.retry();
  await tick();

  h.advance(15000);
  await h.flush();

  assert.equal(h.result.catalogLoading, false);
  assert.ok(h.result.catalogError);

  gate.resolve(h.catalog);
  await work;
  await h.flush();

  assert.equal(h.result.storeAvailable, false);
  h.unmount();
});


test('concurrent catalogue refreshes share one store request', async () => {
  const h = hookHarness();
  await h.flush();

  const gate = deferred();
  let calls = 0;

  h.iap.fetchProducts = async () => {
    calls++;
    return gate.promise;
  };

  const first = h.result.retry();
  await tick();

  const second = h.result.retry();
  const third = h.result.retry();

  h.resume('background');
  h.resume('active');

  await tick();
  const callsWhilePending = calls;

  gate.resolve(h.catalog);
  await Promise.all([first, second, third]);
  await h.flush();

  assert.equal(callsWhilePending, 1);
  assert.equal(h.result.catalogLoading, false);
  assert.equal(h.result.storeAvailable, true);
  assert.equal(h.result.catalogError, null);

  await h.result.retry();
  await h.flush();

  assert.equal(calls, 2);
  assert.equal(h.requests.length, 0);
  assert.equal(h.prepares.length, 0);

  h.unmount();
});


test('onboarding processes a returned receipt without waiting for a missing callback', async () => {
  const h = hookHarness({ recovery: { current: false } }); await h.flush();
  h.iap.requestPurchase = async request => { h.requests.push(request); return receipt(); };
  await h.result.purchase('monthly'); await h.flush();
  assert.equal(h.result.status.isPro, true);
  assert.equal(h.result.statusConfirmed, true);
  assert.equal(h.result.purchasing, false);
  assert.equal(h.recovery.current, false);
  assert.equal(h.verifies.length, 1);
  h.update(receipt()); await h.flush();
  assert.equal(h.verifies.length, 1);
  h.unmount();
});
test('onboarding recovers through one store read if no native receipt callback arrives', async () => {
  const h = hookHarness({ recovery: { current: false } }); await h.flush();
  let reads = 0;
  h.iap.getAvailablePurchases = async () => { reads++; return [receipt()]; };
  await h.result.purchase('monthly'); await h.flush();
  assert.equal(reads, 1); assert.equal(h.verifies.length, 1);
  assert.equal(h.result.status.isPro, true); assert.equal(h.result.purchasing, false);
  h.unmount();
});
test('onboarding missing receipt releases processing but blocks duplicate payment until reconciliation', async () => {
  const h = hookHarness({ recovery: { current: false } }); await h.flush();
  await h.result.purchase('monthly'); await h.flush();
  assert.equal(h.result.purchasing, false); assert.equal(h.result.purchaseCheckRequired, true);
  await h.result.purchase('monthly'); assert.equal(h.requests.length, 1);
  h.available = [receipt()];
  await h.result.restore(); await h.flush();
  assert.equal(h.result.status.isPro, true); assert.equal(h.recovery.current, false);
  h.unmount();
});
test('onboarding releases stalled native request and accepts a late verified receipt', async () => {
  const h = hookHarness({ recovery: { current: false } }); await h.flush();
  const gate = deferred(); h.iap.requestPurchase = () => gate.promise;
  const work = h.result.purchase('monthly'); await tick();
  h.advance(45000); await work; await h.flush();
  assert.equal(h.result.purchasing, false); assert.equal(h.result.purchaseCheckRequired, true);
  h.update(receipt()); await h.flush();
  assert.equal(h.result.status.isPro, true); assert.equal(h.result.purchaseCheckRequired, false);
  gate.resolve(); h.unmount();
});
test('onboarding verified purchase with stalled store finish releases the UI without repeating payment', async () => {
  const h = hookHarness({ recovery: { current: false } }); await h.flush();
  h.iap.requestPurchase = async () => receipt();
  const finish = deferred(); h.iap.finishTransaction = () => finish.promise;
  const work = h.result.purchase('monthly'); await tick();
  h.advance(15000); await work; await h.flush();
  assert.equal(h.result.status.isPro, true); assert.equal(h.result.purchasing, false);
  assert.match(h.result.actionError, /completion/); assert.equal(h.recovery.current, false);
  finish.resolve(); h.unmount();
});
test('onboarding stalled server verification releases the UI but retains the same in-flight receipt work', async () => {
  const h = hookHarness({ recovery: { current: false } }); await h.flush();
  const verify = deferred();
  h.api.verifyNativePurchase = (purchase, account) => { h.verifies.push([purchase.id, account]); return verify.promise; };
  h.iap.requestPurchase = async () => receipt();
  const work = h.result.purchase('monthly'); await tick();
  h.advance(45000); await work; await h.flush();
  assert.equal(h.result.purchasing, false); assert.equal(h.result.purchaseCheckRequired, true);
  await h.result.purchase('monthly'); assert.equal(h.verifies.length, 1);
  h.available = [receipt()];
  const restoring = h.result.restore(); await tick();
  assert.equal(h.verifies.length, 1);
  h.summary = pro; verify.resolve(pro); await restoring; await h.flush();
  assert.equal(h.result.status.isPro, true); assert.equal(h.result.purchaseCheckRequired, false);
  assert.equal(h.finishes.length, 1);
  h.unmount();
});


test('membership status failure offers a working retry without granting access', () => {
  const h = screen({ status: null, statusError: 'Status unavailable' });
  const retry = h.nodes.find(n => n.props?.accessibilityLabel === 'Try again');
  assert.ok(retry);
  retry.props.onPress();
  assert.deepEqual(h.actions, ['retry']);
  assert.doesNotMatch(h.text, /Everything is unlocked|Membership active/);
});

test('empty restore cannot reopen checkout during in-flight server verification',async()=>{
 const h=hookHarness({recovery:{current:false}});await h.flush();
 const check=deferred();
 h.api.verifyNativePurchase=()=>check.promise;
 h.update(receipt());await tick();h.advance(45000);await h.flush();
 assert.equal(h.result.purchasing,false);
 await h.result.restore();await h.flush();
 assert.equal(h.result.purchaseCheckRequired,true);
 await h.result.purchase('monthly');assert.equal(h.requests.length,0);
 check.resolve(pro);await h.flush();
 assert.equal(h.result.status.isPro,true);
 assert.equal(h.finishes.length,1);h.unmount();
});
test('stalled management releases controls and rejects late handoff',async()=>{
 const h=hookHarness({summary:pro});await h.flush();
 let current;
 h.api.openSubscriptionManagement=(_,valid)=>{current=valid;return new Promise(()=>{});};
 const work=h.result.manage();h.advance(45000);
 assert.equal(await work,false);await h.flush();
 assert.equal(h.result.managing,false);
 assert.equal(current(),false);
 assert.match(h.result.actionError,/management/);h.unmount();
});
test('provider without actionable evidence cannot open management',()=>{
 const h=screen({status:{...pro,primaryProvider:'stripe',managementProvider:null}});
 assert.doesNotMatch(h.text,/Manage subscription/);
 assert.match(h.text,/Contact support/);
});
test('blocked purchase without destination offers recovery only',()=>{
 const h=screen({status:{...free,canPurchase:false},statusConfirmed:true});
 assert.doesNotMatch(h.text,/Manage existing subscription|START MY 7-DAY|Subscribe"/);
 assert.match(h.text,/Check membership/);
});
test('explicit restore can retry linked receipts and retains conflict during status outage',async()=>{
 const h=hookHarness({recovery:{current:false}});await h.flush();
 h.available=[receipt()];let checks=0;
 h.api.verifyNativePurchase=async()=>{checks++;throw new h.api.NativeSubscriptionError('Conflict','already_linked');};
 h.api.loadNativeSubscriptionStatus=async()=>{throw Error('offline');};
 await h.result.restore();await h.flush();
 assert.equal(h.result.actionErrorCode,'already_linked');
 assert.equal(h.result.purchaseCheckRequired,true);
 await h.result.restore();await h.flush();
 assert.equal(checks,2);assert.deepEqual(h.finishes,[]);h.unmount();
});
test('linked receipt stays isolated; original owner restores verified access',async()=>{
 const h=hookHarness();await h.flush();
 const verify=h.api.verifyNativePurchase;
 let attempts=0;
 h.api.verifyNativePurchase=async(...args)=>{
   attempts++;
   if(args[1]==='owner-a')throw new h.api.NativeSubscriptionError('Conflict','already_linked');
   return verify(...args);
 };
 const late=h.update;
 h.update(receipt());await h.flush();h.update(receipt());await h.flush();
 assert.equal(h.result.actionErrorCode,'already_linked');
 assert.equal(attempts,1);
 assert.equal(h.finishes.length,0);
 const view=screen(h.result,{props:{membershipRecovery:true}});
 assert.match(view.text,/Already subscribed/);
 assert.doesNotMatch(view.text,/Manage existing|START MY|Subscribe"/);
 view.nodes.find(n=>n.props.accessibilityLabel==='Account settings').props.onPress();
 assert.deepEqual(view.actions,['RecoverySettings']);
 h.switch(null);await h.flush();
 assert.equal(h.result.actionErrorCode,null);
 h.switch('owner-b');await h.flush();late(receipt());await h.flush();
 assert.equal(attempts,1);
 h.available=[receipt()];await h.result.restore();await h.flush();
 assert.equal(h.result.status.isPro,true);
 assert.equal(h.result.actionError,null);
 const accepted=[];
 const render=()=>screen(h.result,{owner:'owner-b',props:{membershipRecovery:true,onMembershipVerified:id=>accepted.push(id)},react:{useEffect:f=>f()}});
 const modal=render().nodes.filter(n=>n.type==='Restored');
 assert.equal(modal.length,1);
 assert.deepEqual(accepted,[]);
 modal[0].props.onDismissed();await h.flush();render();
 assert.deepEqual(accepted,['owner-b']);
 assert.equal(h.finishes.length,1);
 h.unmount();
});

test('unresolved billing offers management instead of another purchase', () => {
  const h = screen({
    status: { ...free, canPurchase: false, managementProvider: 'apple' },
    statusConfirmed: true,
  });
  const manage = h.nodes.find(n => n.props?.accessibilityLabel === 'Manage existing subscription');
  assert.ok(manage);
  manage.props.onPress();
  assert.deepEqual(h.actions, ['manage']);
  const purchase = h.nodes.find(n => n.props?.accessibilityLabel === 'Start my 7-day free trial');
  assert.equal(purchase, undefined);
});


test('membership recovery waits for verified and settled access', () => {
  function recover(overrides = {}, focused = true) {
    const calls = [];
    screen({
      status: pro,
      products: [],
      statusConfirmed: true,
      ...overrides,
    }, {
      focused,
      props: {
        membershipRecovery: true,
        onMembershipVerified: owner => calls.push(owner),
      },
      react: { useEffect: effect => effect() },
    });
    return calls;
  }

  assert.deepEqual(recover(), ['owner-a']);
  for (const state of [
    { status: free },
    { status: null },
    { statusConfirmed: false },
    { statusLoading: true },
    { loading: true },
    { purchasing: true },
    { restoring: true },
    { managing: true },
    { offline: true },
    { statusError: 'Unavailable' },
    { actionError: 'Store completion failed' },
  ]) {
    assert.deepEqual(recover(state), []);
  }
  assert.deepEqual(recover({}, false), []);
});

test('no Back at root, including scheduled Apple cancellation',()=>{
 for(const state of [{},{status:pro,memberships:[scheduledMembership]}]){
   assert.doesNotMatch(screen(state,{back:false}).text,/Close membership|Go back|Not now/);
 }
});
test('mandatory recovery retains settings and removes dismissal', () => {
  const h = screen({}, { props: { membershipRecovery: true } });
  assert.doesNotMatch(h.text, /Not now|Close membership/);
  assert.match(h.text, /Crisis support|Restore purchases/);
  const settings = h.nodes.find(n =>
    n.props?.accessibilityLabel === 'Account settings');
  assert.ok(settings);
  settings.props.onPress();
  assert.deepEqual(h.actions, ['RecoverySettings']);
});
const playFree = { billingPeriod: 'P7D', priceAmountMicros: '0', billingCycleCount: 1, recurrenceMode: 2 };
test('Play restore keeps pending receipts open and completion never acknowledges twice', async () => {
  const h = hookHarness({ os:'android' });
  h.catalog = [playProduct(playOffer('monthly',null,playPaid))];
  await h.flush();
  const completed = { ...receipt(), productId:'membership' };
  h.available = [{ ...completed, purchaseState:'pending' }];
  await h.result.restore(); await h.flush();
  assert.equal(h.verifies.length,0);
  assert.match(h.result.notice,/pending approval/);
  h.update(completed); await h.flush();
  h.update(completed); await h.flush();
  assert.equal(h.verifies.length,1);
  assert.equal(h.finishes.length,0,'Android finishTransaction would repeat the server acknowledgement');
  h.unmount();
});
const playPaid = { billingPeriod: 'P1M', priceAmountMicros: '6990000', formattedPrice: '£6.99', billingCycleCount: 0, recurrenceMode: 1 };
const playOffer = (basePlanId, offerId, ...pricingPhaseList) => ({
  basePlanId, offerId, offerToken: offerId || 'paid', pricingPhases: { pricingPhaseList },
});
const playProduct = (...subscriptionOfferDetailsAndroid) => ({ platform: 'android', id: 'membership', subscriptionOfferDetailsAndroid });
for (const plan of ['monthly','annual']) {
  test('Play validates eligible and ordinary paid ' + plan + ' terms', () => {
    const { api } = serviceHarness('android');
    const paid = plan === 'monthly' ? playPaid : { ...playPaid, formattedPrice: '£49.99', billingPeriod: 'P1Y', priceAmountMicros: '49990000' };
    const base = playOffer(plan, null, paid);
    for (const billingPeriod of ['P7D','P1W']) {
      const trial = playOffer(plan, plan+'-free-trial', { ...playFree, billingPeriod }, paid);
      const [product] = api.mapNativePlanProducts([playProduct(base,trial)]);
      assert.equal(product.trialEligibility,'eligible');
      assert.equal(product.displayPrice,paid.formattedPrice);
      assert.equal(product.offerToken,trial.offerToken);
    }
    const [ordinary] = api.mapNativePlanProducts([playProduct(base)]);
    assert.equal(ordinary.trialEligibility,'ineligible');
    assert.equal(ordinary.offerToken,'paid');
  });
}
test('Play rejects malformed trials, promotions, repeated cycles and wrong recurring periods', () => {
  const { api } = serviceHarness('android');
  const trial = (...phases) => playOffer('monthly','monthly-free-trial',...phases);
  for (const bad of [playOffer('monthly','other',playFree,playPaid),trial(playFree,playFree,playPaid),
    trial({...playFree,billingCycleCount:2},playPaid),trial({...playFree,billingPeriod:'P14D'},playPaid),
    trial(playFree,{...playPaid,billingPeriod:'P1Y'}),trial(playFree,{...playPaid,recurrenceMode:2}),
    trial(playFree,{...playPaid,formattedPrice:''}),trial(playPaid),{...trial(playFree,playPaid),offerToken:''}]) {
    assert.equal(api.mapNativePlanProducts([playProduct(bad)]).length,0);
    const [base] = api.mapNativePlanProducts([playProduct(bad,playOffer('monthly',null,playPaid))]);
    assert.equal(base.offerToken,'paid');
    assert.equal(base.hasSevenDayTrial,false);
  }
});
test('Play checks approved trial before dispatch, blocks duplicate taps and stale accounts', async () => {
  const h = hookHarness({ os:'android' });
  h.catalog = [playProduct(playOffer('monthly','monthly-free-trial',playFree,playPaid))];
  await h.flush();
  const approved = { provider:'google',productId:'membership',basePlanId:'monthly',trialOfferId:'monthly-free-trial',obfuscatedAccountId:'owner' };
  h.api.prepareNativePurchase = async () => ({...approved,trialOfferId:'other'});
  await h.result.purchase('monthly');
  assert.equal(h.requests.length,0);
  const wait = deferred();
  h.api.prepareNativePurchase = () => wait.promise;
  const pending = h.result.purchase('monthly');
  h.switch('other');wait.resolve(approved);await pending;await h.flush();
  assert.equal(h.requests.length,0);
  h.api.prepareNativePurchase = async () => approved;
  await Promise.all([h.result.purchase('monthly'),h.result.purchase('monthly')]);
  assert.equal(h.requests.length,1);
  assert.equal(h.requests[0].request.google.subscriptionOffers[0].offerToken,'monthly-free-trial');
  h.unmount();
});
