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
    useContext: () => null,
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
      if (value.type === type || (typeof value.type === 'function' && value.type.name === type)) found.push(value);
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
    purchase:(...args)=>actions.push(args), restore:()=>actions.push('restore'), retry:()=>actions.push('reload'),
    dismissNotice:()=>{state.notice=null;}, ...overrides };
  const Plan = load('screens/subscreens/OnboardingPlanScreen.tsx', {
    '../../components/ui/MessageModal':'MessageModal',
    '../../components/skeleton/SkeletonBlock':'Skeleton',
    '../../hooks/useTherapists':{useTherapists:()=>({allowed:false})},
    '../../components/subscriptions/MembershipRestoredModal':'Restored',
    '../../lib/webUrl':{webUrl:'https://example.invalid'},
    '../../lib/subscriptionUiState':load('lib/subscriptionUiState.ts',{}),
    '@react-navigation/native':{useIsFocused:()=>state.focused!==false,useNavigation:()=>({navigate:route=>actions.push(route)})},
    react:h.react, 'react-native': {...native,Linking:{openURL:async url=>actions.push(url)}}, 'react-native-safe-area-context':safe,
    '@expo/vector-icons':{Feather:'Icon'},
    '../../components/LimeButton':'LimeButton', '../../components/ui/PillButton':'PillButton',
    '../../contexts/AuthContext':{useAuth:()=>({user:{id:'owner'},signOut:async()=>actions.push('signout')})},
    '../../contexts/NetworkContext':{useNetworkStatus:()=>({isOffline:false, showOfflineAction(){}})},
    '../../components/subscriptions/MembershipSupportSection': load('components/subscriptions/MembershipSupportSection.tsx', {
      react: h.react,
      'react-native': {
        View:'View', Text:'Text', Pressable:'Pressable'
      },
      '@expo/vector-icons': {Feather:'Icon'},
      '../../theme': {colors:{}},
    }),
    '../../hooks/useTherapists':{useTherapists:(id,mode)=>{
      assert.equal(id,'owner'); assert.equal(mode,'access'); return {allowed:state.directoryAllowed};
    }},
    '../../hooks/useNativeSubscriptions':{useNativeSubscriptions:()=>state},
    '../../hooks/useDashboard':{refreshDashboardForUser(){}},
    '../../lib/nativeSubscriptions':{trialDisclosure: p => p?.trialEligibility === 'eligible' && p.hasSevenDayTrial
      ? {price:p.displayPrice,period:p.plan === 'annual' ? 'year' : 'month',trialEndsOn:'27 Dec',firstPaymentOn:'27 Dec',validUntil:null} : null},
    '../../theme':{colors:{}},
    '../../hooks/useAnalyticsPresentation':{useAnalyticsPresentation:()=>()=>{}},
    '../../lib/analyticsContract':{upgradeSource:s=>s},
  });
  const render=()=>h.render(()=>Plan({answersReady:true,saving:false,saveError:null,onBack(){},onComplete:async()=>actions.push('complete'),purchaseRecovery:{current:false},onSupport(){},...props}));
  return {actions,render,state,button:()=>nodes(render(),'PillButton').find(n=>['Start my free trial','Subscribe','Continue','Finish setup','Check purchase','Subscription options unavailable'].includes(n.props.label))?.props};
}
test('family Continue advances locally without persisting completion; the plan owns the final save', async () => {
  const h=runtime(), actions=[], writes=[];
  const q={upsert:row=>{writes.push(row);return q;},select:()=>q,abortSignal:()=>q,single:async()=>({data:writes.at(-1)})};
  const Family=load('screens/subscreens/OnboardingCustodyScreen.tsx',{
    react:h.react,'react-native':native,'react-native-safe-area-context':safe,
    '@expo/vector-icons':{Feather:'Icon'},'../../components/ui/PillButton':'Pill',
    '../../components/ui/MessageModal':'MessageModal',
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
test('directory detour keeps the plan, recovery and crisis access without finishing off-screen',()=>{
  const h=plan({directoryAllowed:true});
  const radio=()=>nodes(h.render(),'Pressable').filter(n=>n.props.accessibilityRole==='radio')[1];
  const entry=()=>nodes(h.render(),'Pressable').find(n=>JSON.stringify(n.children).includes('Find a Therapist'));
  radio().props.onPress();
  entry().props.onPress();
  assert.deepEqual(h.actions,['TherapistDirectory']);
  assert.equal(radio().props.accessibilityState.checked,true);
  h.button().onPress();
  h.state.purchaseCheckRequired=true;
  entry().props.onPress();
  assert.equal(h.button().label,'Check purchase');
  h.state.focused=false;
  h.state.purchaseCheckRequired=false;
  h.state.status={isPro:true,canPurchase:false};
  h.render();
  assert.deepEqual(h.actions,['TherapistDirectory',['monthly','button'],'TherapistDirectory']);
  h.state.focused=true;
  h.render(); h.render();
  assert.equal(h.actions.filter(a=>a==='complete').length,1);
  for(const directoryAllowed of [false,undefined]) {
    const tree=JSON.stringify(plan({directoryAllowed}).render());
    assert.doesNotMatch(tree,/Find a Therapist/);
    assert.match(tree,/Free support/);
  }
});
test('missing or unverified offers expose retry and no purchase action',()=>{
  for(const h of [plan({products:[]}),plan({statusError:'unavailable'}),plan({statusConfirmed:false,statusLoading:true})]){
    assert.equal(h.button(),undefined);
    assert.deepEqual(h.actions,[]);
  }
});
test('pending payments and incomplete answers never dispatch a purchase',()=>{
  for(const h of [
    plan({catalogLoading:true}),
    plan({}, {answersReady:false}),
  ]) {
    assert.equal(h.button().disabled,true);
    h.button().onPress();
    assert.deepEqual(h.actions,[]);
  }
});
test('unavailable catalogue cannot advertise immediate charges from stale products',()=>{
 const h=plan({storeAvailable:false,products:[{plan:'annual',displayPrice:'',trialEligibility:'ineligible'}]});
 assert.doesNotMatch(JSON.stringify(h.render()),/billed immediately|Start my free trial/);
 assert.equal(h.button(),undefined);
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
test('membership footer groups support with legal links and omits account settings and Back',()=>{
  for (const state of [{}, {purchaseCheckRequired:true}, {statusError:'Unavailable'}]) {
    const h=plan(state);
    const tree=h.render();
    assert.doesNotMatch(JSON.stringify(tree),/Account settings|"Back"|Review answers/);
    const footer=nodes(tree,'View').find(view=>view.children.some(child=>child?.props?.accessibilityRole==='link' && JSON.stringify(child).includes('Terms')));
    assert.ok(footer);
    const links=nodes(footer,'Pressable');
    assert.deepEqual(links.map(link=>nodes(link,'Text')[0].children[0]),['Terms','Privacy','EULA','Contact support']);
    links[3].props.onPress();
    assert.deepEqual(h.actions,['https://example.invalid/support']);
  }
});
test('missing answers still allow review before payment',()=>{
  let reviews=0;
  const h=plan({}, {answersReady:false,onBack:()=>reviews++});
  assert.equal(h.button().disabled,true);
  nodes(h.render(),'Pressable').find(n=>JSON.stringify(n).includes('Review answers')).props.onPress();
  assert.equal(reviews,1);
});
test('unconfirmed purchase shows Check purchase without another purchase',()=>{
  for(const state of [{purchaseCheckRequired:true}, {purchaseCheckRequired:true,notice:'Your purchase is pending approval from the store.'}]) {
    const h=plan(state);
    assert.equal(h.button().label,'Check purchase');
    assert.equal(nodes(h.render(),'PillButton').some(n=>n.props.label==='Back'),false);
    h.button().onPress(); assert.deepEqual(h.actions,['restore']);
  }
});
test('initial membership load renders the skeleton before any offer, then reveals both prices together',()=>{
  const h=plan({loading:true,statusLoading:true,statusConfirmed:false,catalogLoading:true,products:[]});
  const first=h.render();
  const skeleton = nodes(first,'OnboardingPlanSkeleton')[0];
  assert.ok(skeleton);
  const placeholders = skeleton.type(skeleton.props);
  assert.equal(placeholders.props.accessibilityLabel,'Loading membership options');
  assert.ok(nodes(placeholders,'Skeleton').length >= 10);
  assert.equal(nodes(first,'Pressable').filter(n=>n.props.accessibilityRole==='radio').length,0);
  assert.equal(h.button(),undefined);
  assert.match(JSON.stringify(first),/Free support/);
  Object.assign(h.state,{loading:false,statusLoading:false,statusConfirmed:true,catalogLoading:false,products:[
    {plan:'annual',displayPrice:'£49.99',trialEligibility:'eligible',hasSevenDayTrial:true},
    {plan:'monthly',displayPrice:'£6.99',trialEligibility:'eligible',hasSevenDayTrial:true}
  ]});
  const ready=h.render();
  assert.equal(nodes(ready,'OnboardingPlanSkeleton').length,0);
  assert.equal(nodes(ready,'Pressable').filter(n=>n.props.accessibilityRole==='radio').length,2);
  assert.match(JSON.stringify(ready),/£49.99/);
  assert.match(JSON.stringify(ready),/£6.99/);
  h.state.catalogLoading=true;
  assert.equal(nodes(h.render(),'Pressable').filter(n=>n.props.accessibilityRole==='radio').length,2);
  assert.equal(h.button().disabled,true);
});

test('in-flight purchase keeps the plan visible and shows recovery only after confirmation stops',()=>{
  const h=plan();
  h.button().onPress();
  Object.assign(h.state,{purchasing:true,purchaseCheckRequired:true});
  const paying=h.render();
  assert.equal(nodes(paying,'Pressable').filter(n=>n.props.accessibilityRole==='radio').length,2);
  assert.equal(h.button().label,'Start my free trial');
  assert.equal(h.button().loading,true);
  assert.equal(h.button().disabled,true);
  assert.equal(nodes(paying,'MessageModal').length,0);
  assert.doesNotMatch(JSON.stringify(paying),/Check your membership|Check purchase/);
  h.button().onPress();
  assert.deepEqual(h.actions,[['annual','button']]);
  h.state.purchasing=false;
  const recovery=h.render();
  const dialog=nodes(recovery,'MessageModal')[0];
  assert.equal(dialog.props.title,'Check your membership');
  assert.match(dialog.props.message,/confirm your purchase/);
  assert.equal(h.button().label,'Check purchase');
  dialog.props.onDismissed();
  assert.equal(nodes(h.render(),'MessageModal')[0].props.message,null);
  assert.deepEqual(h.actions,[['annual','button']]);
  h.button().onPress();
  assert.deepEqual(h.actions,[['annual','button'],'restore']);
});

test('Option D uses the solid lime benefits card, four leading progress segments and lower support link',()=>{
  const h=plan();
  const tree=h.render();
  assert.ok(nodes(tree,'View').some(n=>n.props.className==='rounded-[24px] bg-lime p-lg gap-sm'));
  assert.equal(nodes(tree,'View').filter(n=>n.props.className==='h-[6px] flex-1 rounded-full bg-lime').length,4);
  assert.match(JSON.stringify(tree),/Free support/);
  assert.doesNotMatch(JSON.stringify(tree),/Urgent help|Quick fixes/);
});
function loadMessage(react, OS) {
 return load('components/ui/MessageModal.tsx', {
  react,'react-native':{...native,Platform:{OS},Modal:'Modal'},'@react-navigation/native':{NavigationContext:{}},
  '@expo/vector-icons':{Feather:'Icon'},'../../theme':{colors:{}},'./PillButton':'Button',
 });
}
test('shared messages queue until dismissal, drop duplicates and release on blur', () => {
 let current;
 const react = {};
 for (const hook of Object.keys(runtime().react)) react[hook] = (...args) => current.react[hook](...args);
 const Message = loadMessage(react, 'ios');
 assert.equal(Message({title:'Test',message:null}), null);
 const calls = [];
 function mount(message, focused=true) {
  const h = runtime();
  let blur;
  const nav = {isFocused:()=>focused, addListener:(name,cb)=>{assert.equal(name,'blur');blur=cb;return ()=>{blur=null};}};
  h.react.useContext=()=>nav;
  const render=(deferred=false)=>{
   current=h;
   const dialog=Message({title:'Test',message,deferred,onDismissed:()=>calls.push(message)});
   return h.render(()=>dialog.type(dialog.props));
  };
  return {render,blur:()=>blur(),unmount:h.unmount};
 }
 const first=mount('Saved'),duplicate=mount('Saved'),second=mount('Try again'),hidden=mount('Inactive',false);
 first.render();duplicate.render();second.render();hidden.render();
 assert.equal(duplicate.render(),null);
 assert.equal(hidden.render(),null);
 assert.equal(second.render(),null);
 const visible=first.render();
 assert.equal(visible.props.visible,true);
 assert.equal(nodes(visible,'Button')[0].props.label,'Close');
 visible.props.onRequestClose();
 const closing=first.render();
 assert.equal(closing.props.visible,false);
 assert.equal(second.render(),null);
 closing.props.onDismiss();
 assert.equal(first.render(),null);
 assert.equal(duplicate.render(),null);
 assert.equal(second.render().props.visible,true);
 const last=mount('Next');
 last.render(true);assert.equal(last.render(true),null);
 last.render();assert.equal(last.render(),null);
 second.blur();assert.equal(second.render(),null);
 assert.equal(last.render().props.visible,true);
 last.unmount();
 assert.deepEqual(calls,['Saved']);
 first.unmount();second.unmount();duplicate.unmount();hidden.unmount();
});

test('mixed forms retain validation beside the field and send only failures to the shared modal',()=>{
 const h=runtime();
 const Form=load('components/InlineFormError.tsx',{react:h.react,'react-native':native,'./ui/MessageModal':'Message'});
 assert.equal(Form({modalTitle:'Steps',message:null}),null);
 const field=Form({modalTitle:'Steps',message:{inline:'Enter a number'}});
 assert.equal(field.type,'View');
 assert.equal(field.props.accessibilityRole,'alert');
 assert.equal(nodes(field,'Text')[0].children[0],'Enter a number');
 assert.equal(Form({message:'Could not load'}).type,'View');
 const failure=Form({modalTitle:'Steps',message:'Could not save'});
 assert.equal(failure.type,'Message');
 assert.equal(failure.props.message,'Could not save');
});

for (const OS of ['ios','android']) test(OS+' restore modal waits for dismissal and continues exactly once',()=>{
 const h=runtime();
 const Modal=load('components/subscriptions/MembershipRestoredModal.tsx',{
  react:h.react,'react-native':native,'../ui/MessageModal':loadMessage(h.react,OS),
 });
 let calls=0;
 const render=()=>h.render(()=>{
  const wrapper=Modal({onDismissed:()=>calls++});
  const dialog=wrapper.type(wrapper.props);
  return dialog.type(dialog.props);
 });
 assert.equal(render(),null);
 const tree=render();
 assert.equal(tree.props.visible,true);
 assert.match(JSON.stringify(tree),/Membership restored/);
 assert.match(JSON.stringify(tree),/Your Dad Health membership has been successfully restored\. All your features are unlocked\./);
 const button=nodes(tree,'Button')[0];
 assert.equal(button.props.label,'Continue to app');
 assert.equal(render().props.visible,true);
 assert.equal(calls,0);
 button.props.onPress();button.props.onPress();
 const closing=render();
 assert.equal(closing.props.visible,false);
 assert.equal(calls,OS==='ios'?0:1);
 closing.props.onDismiss();closing.props.onDismiss();render();
 assert.equal(calls,1);
});
test('verified restore waits for acknowledgement before completing valid setup',()=>{
 for(const answersReady of [true,false]){
  const h=plan({dismissRestore:()=>true},{answersReady});
  if(answersReady)h.button().onPress();
  h.actions.length=0;
  h.state.status={isPro:true,canPurchase:false};h.state.restoreConfirmed=true;
  const tree=h.render();h.render();assert.deepEqual(h.actions,[]);
  nodes(tree,'Restored')[0].props.onDismissed();
  assert.deepEqual(h.actions,answersReady?['complete']:[]);
 }
});
test('purchase confirmation holds setup until acknowledged without charging again', async()=>{
 const h=plan({dismissNotice:()=>{h.state.notice=null;}});
 h.button().onPress();
 h.state.status={isPro:true,canPurchase:false};
 h.state.notice='Your membership is now active.';
 const dialog=nodes(h.render(),'MessageModal')[0];
 assert.equal(dialog.props.message,h.state.notice);
 h.render();assert.deepEqual(h.actions,[['annual','button']]);
 dialog.props.onDismissed();h.render();await Promise.resolve();h.render();
 assert.deepEqual(h.actions,[['annual','button'],'complete']);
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

test('linked subscription offers deliberate secure switching and never offers a second purchase', () => {
  const h=plan({purchaseCheckRequired:true,actionError:'Already linked',actionErrorCode:'already_linked'});
  const tree=h.render();
  assert.doesNotMatch(JSON.stringify(tree),/7 days free|Manage existing|Subscribe"/);
  assert.match(JSON.stringify(tree),/Restore purchases/);
  assert.deepEqual(h.actions,[]);
  nodes(tree,'PillButton').find(n=>n.props.label==='Switch account').props.onPress();
  assert.deepEqual(h.actions,['signout']);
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
