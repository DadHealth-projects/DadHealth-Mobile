import test from 'node:test';
import ts from 'typescript';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');

const ui = read('components/subscriptions/CancellationFlow.tsx');
const hook = read('hooks/useNativeSubscriptions.ts');
const service = read('lib/nativeSubscriptions.ts');
const screen = read('screens/subscreens/ProSubscriptionScreen.tsx');

test('cancellation continues directly to provider handoff', () => {
  const flow = ui.slice(
    ui.indexOf('const continueFromReason'),
    ui.indexOf('const handoff')
  );
  assert.match(flow, /setStep\('handoff'\)/);
  assert.match(flow, /setSelectedId\(selected.id\)/);
});

test('cancellation feedback and provider management remain available', () => {
  assert.match(ui, /await saveCancellationFeedback\(owner, attempt\)/);
  assert.match(ui, /await manage\(selected.id\)/);
  assert.match(ui, /Continue without saving feedback/);
});

test('confirmed scheduled cancellation retains access until expiry', () => {
  const exports = {};
  const source = ui.slice(ui.indexOf('export function isScheduledAppleMembership'));
  vm.runInNewContext(ts.transpile(source, { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React }, 'ui.tsx'), {
    exports, colors: {}, MessageModal:'MessageModal', SafeAreaView:'safe', ScrollView:'scroll', Pressable:'button', View:'view',
    Text:'text', Feather:'icon', MaterialCommunityIcons:'icon',
    React:{createElement:(_,props,...children)=>children.join('')},
  });
  const end = new Date(Date.now()+86400000).toISOString();
  const render = overrides => exports.CancellationScheduled({subscription:{
    provider:'apple', status:'active', canCancel:true, currentPeriodEnd:end,
    cancellation:{state:'scheduled',end}, ...overrides,
  }});
  assert.match(render({}),/keep full access until this date/);
  assert.equal(render({currentPeriodEnd:new Date(0).toISOString()}),null);
  assert.equal(render({cancellation:{state:'unknown'}}),null);
  assert.match(render({cancellation:{state:'scheduled',end:null}}),/verified membership status/);
});

test('retention discount functionality is absent', () => {
  for (const source of [ui, hook, service, screen]) {
    assert.doesNotMatch(source, /RetentionOffer|OFFER_COPY|redeemOffer|loadOffer|retentionOfferApplied|withOffer:/);
  }
});
