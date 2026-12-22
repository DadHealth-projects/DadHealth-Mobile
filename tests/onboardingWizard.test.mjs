import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function runtime() {
  let index = 0;
  const values = [], effects = [];
  let pending = [];
  const react = {
    Fragment:'Fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    useState(initial) {
      const i = index++;
      if (!(i in values)) values[i] = initial;
      return [values[i], value => { values[i] = typeof value === 'function' ? value(values[i]) : value; }];
    },
    useCallback: f => f,
    useEffect(fn, deps) {
      const i = index++;
      if (!effects[i] || deps.some((v,j) => v !== effects[i].deps[j])) pending.push(() => {
        effects[i]?.cleanup?.();
        effects[i] = {deps, cleanup:fn()};
      });
    },
    useReducer: () => { index++; return [0, () => {}]; },
    useRef: v => { const i = index++; return values[i] ??= { current: v }; },
  };
  return { react, render: fn => { index = 0; pending = []; const tree = fn(); pending.forEach(effect=>effect()); return tree; }, unmount:()=>effects.forEach(e=>e?.cleanup?.()) };
}
function load(file, mocks) {
  const source = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(source, { module, exports: module.exports, require: name => {
    if (!(name in mocks)) throw new Error('Unexpected import: ' + name);
    return mocks[name];
  }, setTimeout, clearTimeout, AbortController, Date, Boolean, Math });
  return module.exports.default;
}
function nodes(tree, type) {
  const found = [];
  function walk(value) {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object') {
      if (value.type === type) found.push(value);
      walk(value.children);
    }
  }
  walk(tree); return found;
}
const native = { Pressable:'Pressable', ScrollView:'ScrollView', Text:'Text', View:'View', Linking:{openURL:async()=>{}}, AppState:{addEventListener:()=>({remove(){}})} };
const safe = { SafeAreaView:'SafeAreaView' };

test('single questionnaire route moves between all four steps without losing the shared draft', () => {
  const h = runtime(), progress = { choices: { goals: ['Focus'], custody: 'daily', ages: ['child'] } };
  const Flow = load('screens/subscreens/OnboardingFlowScreen.tsx', {
    react: h.react, 'react-native': native, 'react-native-safe-area-context': safe,
    '../../contexts/OnboardingProgressContext': { useSharedOnboardingProgress: () => progress },
    '../../components/CrisisSupportSheet': 'Crisis',
    '../../components/mind/MindQuickFixes': 'QuickFixes',
    '../../components/ui/PillButton': 'Back',
    './WelcomeScreen': 'Welcome', './OnboardingGoalsScreen': 'Goals',
    './OnboardingCustodyScreen': 'Family', './OnboardingPlanScreen': 'Plan',
  });
  const render = () => h.render(Flow);
  nodes(render(), 'Welcome')[0].props.onContinue();
  const goals = nodes(render(), 'Goals')[0];
  assert.equal(goals.props.progress, progress);
  goals.props.onContinue();
  const family = nodes(render(), 'Family')[0];
  assert.equal(family.props.progress, progress);
  family.props.onBack();
  nodes(render(), 'Goals')[0].props.onContinue();
  nodes(render(), 'Family')[0].props.onContinue();
  const final = nodes(render(), 'Family')[0];
  assert.equal(final.props.onContinue, undefined);
  assert.equal(final.props.renderPlan({}).type, 'Plan');
  final.props.onBack();
  assert.equal(nodes(render(), 'Family')[0].props.progress, progress);
  assert.equal(progress.choices.ages[0], 'child');
  const source = readFileSync('navigation/AppNavigator.tsx', 'utf8');
  assert.match(source, /name="Welcome" component=\{OnboardingFlowScreen\}/);
  assert.doesNotMatch(source, /<Stack\.Screen name="Onboarding(?:Goals|Custody)"/);
});

function plan(overrides = {}, props = {}) {
  const h = runtime(), actions = [];
  const products = [
    { plan:'annual', displayPrice:'£49.99', trialEligibility:'eligible', hasSevenDayTrial:true },
    { plan:'monthly', displayPrice:'£6.99', trialEligibility:'eligible', hasSevenDayTrial:true },
  ];
  const state = { status: { isPro:false, canPurchase:true }, products, storeSupported:true, storeAvailable:true,
    loading:false, statusLoading:false, statusConfirmed:true, catalogLoading:false, purchasing:false, restoring:false, managing:false,
    purchase:(...args)=>actions.push(args), restore:()=>actions.push('restore'), retry:()=>actions.push('reload'), ...overrides };
  const Plan = load('screens/subscreens/OnboardingPlanScreen.tsx', {
    react:h.react, 'react-native': native, 'react-native-safe-area-context':safe,
    '@expo/vector-icons':{Feather:'Icon'},
    '../../components/LimeButton':'LimeButton', '../../components/ui/PillButton':'PillButton',
    '../../contexts/AuthContext':{useAuth:()=>({user:{id:'owner'},signOut:async()=>actions.push('signout')})},
    '../../contexts/NetworkContext':{useNetworkStatus:()=>({isOffline:false, showOfflineAction(){}})},
    '../../hooks/useNativeSubscriptions':{useNativeSubscriptions:()=>state},
    '../../hooks/useDashboard':{refreshDashboardForUser(){}},
    '../../lib/nativeSubscriptions':{trialDisclosure: p => p?.trialEligibility === 'eligible' && p.hasSevenDayTrial
      ? {price:p.displayPrice,period:p.plan === 'annual' ? 'year' : 'month',trialEndsOn:'27 Dec',firstPaymentOn:'27 Dec',validUntil:null} : null},
    '../../theme':{colors:{}},
    '../../hooks/useAnalyticsPresentation':{useAnalyticsPresentation:()=>()=>{}},
    '../../lib/analyticsContract':{upgradeSource:s=>s},
  });
  const render=()=>h.render(()=>Plan({answersReady:true,saving:false,saveError:null,onBack(){},onComplete:async()=>actions.push('complete'),purchaseRecovery:{current:false},onSupport(){},...props}));
  return {actions,render,state,button:()=>nodes(render(),'PillButton').find(n=>['Start my free trial','Subscribe','Continue','Finish setup','Check purchase','Subscription options unavailable'].includes(n.props.label)).props};
}
test('family Continue advances locally without persisting completion; the plan owns the final save', async () => {
  const h=runtime(), actions=[], writes=[];
  const q={upsert:row=>{writes.push(row);return q;},select:()=>q,abortSignal:()=>q,single:async()=>({data:writes.at(-1)})};
  const Family=load('screens/subscreens/OnboardingCustodyScreen.tsx',{
    react:h.react,'react-native':native,'react-native-safe-area-context':safe,
    '@expo/vector-icons':{Feather:'Icon'},'../../components/ui/PillButton':'Pill',
    '../../components/LimeButton':'LimeButton','../../components/Card':'Card',
    '../../contexts/AuthContext':{useAuth:()=>({user:{id:'owner'},acceptSavedOnboarding:()=>{actions.push('accepted');return true;}})},
    '../../lib/onboarding':{GOALS:[{title:'Focus'}],CUSTODY_OPTIONS:[{value:'daily'}],CHILD_AGE_OPTIONS:[{value:'child'}],
      LEGACY_CUSTODY_MAP:{daily:'daily'},onboardingSaveErrorMessage:()=> 'save error'},
    '../../lib/supabase':{supabase:{from:()=>q}},
    '../../theme':{colors:{}},
  });
  const progress={pendingSaveOwner:{current:null},ready:true,choices:{goals:['Focus'],custody:'daily',ages:['child']},error:''};
  const family=h.render(()=>Family({progress,onBack(){},onContinue:()=>actions.push('plan')}));
  await nodes(family,'LimeButton')[0].props.onPress();
  assert.deepEqual(actions,['plan']);
  assert.equal(writes.length,0);
  let finish;
  h.render(()=>Family({progress,onBack(){},renderPlan:props=>{finish=props.onComplete;return null;}}));
  await finish();
  assert.equal(writes.length,1);
  assert.equal(writes[0].onboarding_complete,true);
  assert.equal(writes[0].user_id,'owner');
  assert.deepEqual(actions,['plan','accepted']);
});
test('Option D defaults to annual, selects monthly, and starts only the chosen native purchase',()=>{
  const h=plan();
  assert.equal(h.button().label,'Start my free trial');
  assert.equal(h.button().disabled,false);
  assert.match(JSON.stringify(h.render()),/SAVE 40%/);
  const rows=nodes(h.render(),'Pressable').filter(n=>n.props.accessibilityRole==='radio');
  assert.equal(rows[0].props.accessibilityState.checked,true);
  rows[1].props.onPress();
  h.button().onPress();
  assert.deepEqual(h.actions,[['monthly','button']]);
});
test('unknown offers, pending payments, errors and incomplete answers never dispatch a purchase',()=>{
  for(const h of [
    plan({products:[]}), plan({statusError:'unavailable'}), plan({catalogLoading:true}),
    plan({}, {answersReady:false}),
  ]) {
    assert.equal(h.button().disabled,true);
    h.button().onPress();
    assert.deepEqual(h.actions,[]);
  }
});
test('ineligible account gets paid wording, not a free trial promise',()=>{
  const h=plan({products:[{plan:'annual',displayPrice:'£49.99',trialEligibility:'ineligible',hasSevenDayTrial:false}]});
  assert.equal(h.button().label,'Subscribe');
  assert.doesNotMatch(JSON.stringify(h.render()),/Start your 7-day|Free trial/);
});
test('existing subscribers wait for Continue even with verified access', async()=>{
  for (const extra of [{}, {actionError:'store completion failed'}, {catalogLoading:true}]) {
    const ready=plan({status:{isPro:true,canPurchase:false},...extra});
    ready.render(); ready.render(); await Promise.resolve(); ready.render();
    assert.deepEqual(ready.actions,[]);
    assert.equal(ready.button().label,'Continue');
    ready.button().onPress();
    assert.deepEqual(ready.actions,['complete']);
  }
  for(const h of [
    plan({status:{isPro:true},purchasing:true}),
    plan({status:{isPro:true},restoring:true}),
    plan({status:{isPro:true},statusError:'unavailable'}),
    plan({status:{isPro:true},statusConfirmed:false}),
  ]) {
    assert.equal(h.button().disabled,true);
    h.button().onPress();
    assert.deepEqual(h.actions,[]);
  }
});
test('a failed final save offers Finish setup, never a second native charge', async()=>{
  const h=plan({status:{isPro:true,canPurchase:false}}, {saveError:'Could not save'});
  h.render();
  assert.deepEqual(h.actions,[]);
  assert.equal(h.button().label,'Finish setup');
  h.button().onPress(); await Promise.resolve(); h.render();
  assert.deepEqual(h.actions,['complete']);
  h.button().onPress();
  assert.deepEqual(h.actions,['complete','complete']);
});
test('unconfirmed purchase shows Check purchase and Back, without another purchase',()=>{
  for(const state of [{purchaseCheckRequired:true}, {notice:'Your purchase is pending approval from the store.'}]) {
    const h=plan(state);
    assert.equal(h.button().label,'Check purchase');
    assert.equal(nodes(h.render(),'PillButton').find(n=>n.props.label==='Back').props.disabled,false);
    h.button().onPress(); assert.deepEqual(h.actions,['restore']);
  }
});
test('Option D uses the solid lime benefits card, four leading progress segments and lower support link',()=>{
  const h=plan();
  const tree=h.render();
  assert.ok(nodes(tree,'View').some(n=>n.props.className==='rounded-[24px] bg-lime p-lg gap-sm'));
  assert.equal(nodes(tree,'View').filter(n=>n.props.className==='h-[6px] flex-1 rounded-full bg-lime').length,4);
  assert.match(JSON.stringify(tree),/Free support/);
  assert.doesNotMatch(JSON.stringify(tree),/Urgent help|Quick fixes/);
});
test('new subscriber automatically completes only after a purchase and verified access', async()=>{
  const h=plan();
  h.button().onPress();
  assert.deepEqual(h.actions,[['annual','button']]);
  h.state.purchasing=true;
  h.state.status={isPro:true,canPurchase:false};
  h.render();
  assert.deepEqual(h.actions,[['annual','button']]);
  h.state.purchasing=false;
  h.render(); await Promise.resolve(); h.render();
  assert.deepEqual(h.actions,[['annual','button'],'complete']);
});

test('linked subscription preserves recovery without account switching', () => {
  const h = plan({purchaseCheckRequired:true,actionError:'Already linked'});
  const tree = h.render();
  assert.equal(h.button().label, 'Check purchase');

  const content = JSON.stringify(tree);
  assert.ok(content.indexOf('7 days free, then') < content.indexOf('Check purchase'));

  assert.equal(nodes(tree,'PillButton').some(n=>n.props.label==='Switch account'),false);
});

test('access confirmed without tapping purchase does not skip Option D',()=>{
  const h=plan({status:null,statusLoading:true});
  h.render();
  h.state.status={isPro:true,canPurchase:false};
  h.state.statusLoading=false;
  h.render();
  assert.deepEqual(h.actions,[]);
  assert.equal(h.button().label,'Continue');
});
