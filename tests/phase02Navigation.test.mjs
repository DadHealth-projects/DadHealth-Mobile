import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { createUpgradeMomentSession } from '../lib/upgradeMomentManager.js';
const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const compile = source => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React } }).outputText;
/** The real onboarding hand-off state (added in dc4a932); no owner is set unless a test sets one. */
function loadOnboardingHandoff() { const exports={}; vm.runInNewContext(compile(read('lib/onboardingHandoff.ts')),{exports}); return exports; }
const request = { id:'weeklyReport', screen:'today', feature:'weekly_report', userId:'a', isPro:false, trialActive:false, loading:false, featureAccess:false, hasCompletedAction:true, proactiveEligible:true };

test('explicit prompts reopen without consuming or bypassing automatic caps', () => {
  const m=createUpgradeMomentSession();
  assert.equal(m.request(request),true); m.dismiss('today');
  assert.equal(m.request(request),false);
  for(let i=0;i<3;i++) { assert.equal(m.request({...request,trigger:'explicit',hasCompletedAction:false}),true); assert.equal(m.request({...request,trigger:'explicit'}),false); m.dismiss('today'); }
  assert.equal(m.request(request),false);
  const fresh=createUpgradeMomentSession(); fresh.request({...request,trigger:'explicit'}); fresh.dismiss('today'); assert.equal(fresh.request(request),true);
});
test('explicit prompts still reject Pro, trial, unknown and loading access',()=>{
  for(const change of [{isPro:true},{isPro:null},{trialActive:true},{trialActive:null},{featureAccess:null},{featureAccess:true},{loading:true}]) assert.equal(createUpgradeMomentSession().request({...request,trigger:'explicit',...change}),false);
});
function providerHarness(handoff = loadOnboardingHandoff()) {
 const h={owner:'a',events:[],actions:[],ready:true,handoff}; let cursor=0,queued=[];const slots=[],effects=[];
 const same=(a,b)=>a&&b&&a.length===b.length&&a.every((x,i)=>x===b[i]);
 const react={createContext:()=>({Provider:'Provider'}),useContext:()=>null,
  createElement:(type,props,...children)=>({type,props:props??{},children}),
  useRef:v=>{const i=cursor++;return slots[i]??={current:v};},
  useState:v=>{const i=cursor++;if(!(i in slots))slots[i]=typeof v==='function'?v():v;return [slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v;}];},
  useMemo:(fn,deps)=>{const i=cursor++;if(!same(slots[i]?.deps,deps))slots[i]={deps,value:fn()};return slots[i].value;},
  useCallback:(fn,deps)=>react.useMemo(()=>fn,deps),
  useEffect:(fn,deps)=>{const i=cursor++;if(!same(effects[i]?.deps,deps))queued.push(()=>{effects[i]?.cleanup?.();effects[i]={deps,cleanup:fn()};});}};
 const navigationRef={isReady:()=>h.ready,getCurrentRoute:()=>({name:h.route??'Tabs'}),dispatch:a=>h.actions.push(a)};
 const mocks={react,'@react-navigation/native':{StackActions:{push:(name,params)=>({name,params})}},'../components/ProPromptModal':{default:'Prompt'},'../lib/proMoments':{PRO_MOMENTS:{weeklyReport:{body:'Weekly report'}}},'../lib/upgradeMomentManager':{createUpgradeMomentSession},'../lib/analytics':{trackEvent:(...a)=>h.events.push(a)},'./AuthContext':{useAuth:()=>({user:h.owner?{id:h.owner}:null})},'../lib/onboardingHandoff':handoff};
  const query={select:()=>query,eq:()=>query,order:()=>query,limit:()=>query,maybeSingle:async()=>({data:{date:'2026-01-01'}})};
  mocks['../lib/supabase']={supabase:{from:()=>query,rpc:async()=>({data:{timezone:'UTC'}})}};
  mocks['../lib/checkInCalendar']={parseCheckInCalendar:data=>data,checkInDate:()=> h.today ?? '2026-01-04'};
  mocks['react-native']={AppState:{addEventListener:()=>({remove(){}})}};
  h.settle=async()=>{await new Promise(resolve=>setImmediate(resolve));h.render();};
 const exports={};vm.runInNewContext(compile(read('contexts/UpgradeMomentContext.tsx')),{exports,require:n=>{assert.ok(n in mocks,n);return mocks[n];}});
 h.render=()=>{cursor=0;queued=[];const tree=exports.UpgradeMomentProvider({children:null,navigationRef});h.request=tree.props.value.requestMoment;h.modal=tree.children[1];queued.forEach(fn=>fn());};
 h.unmount=()=>effects.forEach(e=>e?.cleanup?.());h.render();h.render();return h;
}
test('prompt waits for native dismissal, navigates once with metadata and reopens',()=>{
 const h=providerHarness();assert.equal(h.request({...request,trigger:'explicit'}),true);h.render();h.modal.props.onUpgrade();h.modal.props.onUpgrade();assert.equal(h.actions.length,0);h.render();assert.equal(h.modal.props.visible,false);h.modal.props.onDismissed();h.modal.props.onDismissed();assert.equal(h.actions.length,1);assert.equal(h.actions[0].params.feature,'weekly_report');h.render();assert.equal(h.request({...request,trigger:'explicit'}),true);h.unmount();
});
test('account change cancels old callbacks and isolates explicit requests', async () => {
  const h = providerHarness();
  const first = { ...request, trigger: 'explicit', userId: 'a' };
  const second = { ...request, trigger: 'explicit', userId: 'b' };

  await h.settle();
  assert.equal(h.request(first), true);
  h.render();
  h.modal.props.onUpgrade();
  h.render();

  const oldDismiss = h.modal.props.onDismissed;
  const oldRequest = h.request;

  h.owner = 'b';
  h.render();
  await h.settle();

  oldDismiss();
  assert.equal(h.actions.length, 0);
  assert.equal(oldRequest(first), false);
  assert.equal(oldRequest(second), false);
  assert.equal(h.request(first), false);
  assert.equal(h.request(second), true);

  h.render();
  assert.equal(h.request(second), false);
  h.modal.props.onDismiss();
  h.render();
  h.modal.props.onDismissed();
  h.render();

  assert.equal(h.request(second), true);
  assert.equal(h.actions.length, 0);
  h.unmount();
});

test('unmounted prompt cannot navigate from a late dismissal', async () => {
  const h = providerHarness();
  await h.settle();

  assert.equal(h.request({ ...request, trigger: 'explicit' }), true);
  h.render();
  h.modal.props.onUpgrade();
  h.render();

  const finish = h.modal.props.onDismissed;
  h.unmount();
  finish();

  assert.equal(h.actions.length, 0);
});

function navigationHarness(handoff = loadOnboardingHandoff()) {
 const h={handoff,events:[],actions:[],state:{key:'stack-a',index:0,routes:[{key:'origin',name:'Tabs'}]},listeners:new Set(),auth:new Set(),timers:new Map()};
 const nav={getParent:()=>undefined,getState:()=>h.state,addListener:(_,fn)=>{h.listeners.add(fn);return()=>h.listeners.delete(fn);},dispatch:a=>h.actions.push(a)};
 let timerId = 0;
 const exports={};vm.runInNewContext(compile(read('lib/proNavigation.ts')),{
  exports,
  setTimeout: (fn, delay) => {
    h.timers.set(++timerId, {fn, delay});
    return timerId;
  },
  clearTimeout: id => h.timers.delete(id),
  require:n=>{
  if(n==='@react-navigation/native')return {StackActions:{push:(name,params)=>({name,params})}};
  if(n==='./onboardingHandoff')return handoff;
  if(n==='./supabase')return {supabase:{auth:{onAuthStateChange:fn=>{h.auth.add(fn);return {data:{subscription:{unsubscribe:()=>h.auth.delete(fn)}}};}}}};
  return {trackEvent:(...a)=>h.events.push(a)};
 }});
 h.open=(owner='a')=>exports.navigateToProSubscription(nav,'aiWorkout','AI Workout',owner,'lock','ai_workout');
 h.emit=()=>[...h.listeners].forEach(fn=>fn());
 h.showPro=()=>{h.state={...h.state,index:1,routes:[h.state.routes[0],{key:'pro-new',name:'ProSubscription',params:h.actions.at(-1).params}]};h.emit();};
 return h;
}
test('upgrade prompts wait until onboarding and the first check-in hand-off finish',()=>{
 const handoff=loadOnboardingHandoff();handoff.setupOwner('a',false);const h=providerHarness(handoff);
 assert.equal(h.request({...request,trigger:'explicit'}),false,'setup incomplete');
 handoff.setupOwner('a',true);handoff.beginInitialCheckIn('a');assert.equal(h.request({...request,trigger:'explicit'}),false,'first check-in pending');
 handoff.finishInitialCheckIn('a');assert.equal(h.request({...request,trigger:'explicit'}),true);
 assert.equal(loadOnboardingHandoff().setupBlocksUpgrade('a'),false,'no owner set: never blocks');
});
test('Pro navigation is blocked during onboarding for that owner only',()=>{
 const handoff=loadOnboardingHandoff();handoff.setupOwner('a',false);const h=navigationHarness(handoff);
 assert.equal(h.open('a'),false);assert.equal(h.actions.length,0);
 handoff.setupOwner('a',true);assert.notEqual(h.open('a'),false);assert.equal(h.actions.length,1);
});
test('explicit Pro navigation works after onboarding while initial check-in is pending', () => {
  const handoff = loadOnboardingHandoff();
  handoff.setupOwner('a', false);
  handoff.beginInitialCheckIn('a');
  handoff.setupOwner('a', true);

  const h = navigationHarness(handoff);

  assert.equal(handoff.initialCheckInPending('a'), true);
  assert.equal(h.open('a'), true);
  assert.equal(h.actions.length, 1);
  h.showPro();

  assert.equal(handoff.initialCheckInPending('a'), true);
  assert.equal(handoff.setupBlocksUpgrade('a'), true);
});

test('unrelated state events cannot release pending Pro navigation; Back allows another entry',()=>{
 const h=navigationHarness();h.open();h.emit();h.emit();h.open();
 assert.equal(h.actions.length,1);assert.equal(h.listeners.size,1);assert.equal(h.auth.size,1);
 assert.equal(h.events.filter(e=>e[0]==='paywall_opened').length,1);
 assert.equal(h.actions[0].params.source,'aiWorkout');assert.equal(h.actions[0].params.feature,'ai_workout');
 h.showPro();assert.equal(h.listeners.size,0);assert.equal(h.auth.size,0);h.open();assert.equal(h.actions.length,1);
 h.state={...h.state,index:0,routes:[h.state.routes[0]]};h.emit();h.open();assert.equal(h.actions.length,2);h.showPro();
 assert.equal(h.listeners.size,0);assert.equal(h.auth.size,0);
});
test('unobserved Pro navigation expires and allows a deliberate retry', () => {
  const h = navigationHarness();

  assert.equal(h.open(), true);
  assert.equal(h.open(), false);
  assert.equal(h.actions.length, 1);
  assert.equal(h.timers.size, 1);

  for (const [id, timer] of [...h.timers]) {
    h.timers.delete(id);
    timer.fn();
  }

  assert.equal(h.listeners.size, 0);
  assert.equal(h.auth.size, 0);
  assert.equal(h.open(), true);
  assert.equal(h.actions.length, 2);

  h.showPro();
  assert.equal(h.timers.size, 0);
  assert.equal(h.listeners.size, 0);
  assert.equal(h.auth.size, 0);
});

test('navigator reset releases pending lock and removes listeners',()=>{
 for(const change of [{key:'stack-b'},{routes:[{key:'replacement',name:'Tabs'}]}]) {
  const h=navigationHarness();h.open();h.state={...h.state,...change};h.emit();assert.equal(h.listeners.size,0);assert.equal(h.auth.size,0);h.open();assert.equal(h.actions.length,2);h.showPro();
 }
});
test('account changes release navigation protection without waiting for another tap',()=>{
 const h=navigationHarness();h.open();const stale=[...h.auth][0];stale('SIGNED_IN',{user:{id:'b'}});
 assert.equal(h.listeners.size,0);assert.equal(h.auth.size,0);h.open('b');stale('SIGNED_OUT',null);assert.equal(h.listeners.size,1);h.showPro();assert.equal(h.listeners.size,0);assert.equal(h.auth.size,0);
});
test('same-account auth refresh preserves pending lock; next-owner call cleans old claim',()=>{
 const h=navigationHarness();h.open();[...h.auth][0]('TOKEN_REFRESHED',{user:{id:'a'}});h.emit();h.open();assert.equal(h.actions.length,1);
 h.open('b');assert.equal(h.actions.length,2);assert.equal(h.auth.size,1);assert.equal(h.listeners.size,1);h.showPro();assert.equal(h.auth.size,0);
});

function sheetHarness() {
 const source=read('components/AccountSheet.tsx');
 const animation=source.slice(source.indexOf('  const visibilityCycle ='),source.indexOf('  const onLayout ='));
 const membership=source.slice(source.indexOf('  const closeMembership ='),source.indexOf('  const dashboardRows:'));
 const h={visible:true,mounted:true,owner:{owner:'a'},pending:{current:null},frames:new Map(),animations:[],opened:0,closed:0};
 let cursor=0,queued=[],frameId=0,activeAnimation=null;const slots=[],effects=[];
 const same=(a,b)=>a&&b&&a.length===b.length&&a.every((v,i)=>v===b[i]);
 const ctx={exports:{},SCREEN_HEIGHT:800,ANIM_MS:300,sheetHeight:400,
  useRef:v=>{const i=cursor++;return slots[i]??={current:v};},
  useMemo:(fn,deps)=>{const i=cursor++;if(!same(slots[i]?.deps,deps))slots[i]={deps,value:fn()};return slots[i].value;},
  useEffect:(fn,deps)=>{const i=cursor++;if(!same(effects[i]?.deps,deps))queued.push(()=>{effects[i]?.cleanup?.();effects[i]={deps,cleanup:fn()};});},
  requestAnimationFrame:fn=>{h.frames.set(++frameId,fn);return frameId;},cancelAnimationFrame:id=>h.frames.delete(id),
  setMounted:v=>h.mounted=v,onClose:()=>{h.closed++;h.visible=false;},
  Animated:{timing:()=>({start:fn=>{activeAnimation?.({finished:false});activeAnimation=fn;h.animations.push(fn);}})},
  translateY:{setValue(){},stopAnimation(){activeAnimation?.({finished:false});activeAnimation=null;}},
 };
 const js=compile('export function render() { '+animation+membership+' return {closeMembership,finishMembershipDismissal}; }');
 vm.runInNewContext(js,ctx);
 h.render=()=>{cursor=0;queued=[];Object.assign(ctx,{visible:h.visible,mounted:h.mounted,ownerScope:h.owner,currentOwner:{current:h.owner},pendingMembership:h.pending});h.result=ctx.exports.render();queued.forEach(fn=>fn());};
 h.flushFrame=()=>{const frames=[...h.frames.values()];h.frames.clear();frames.forEach(fn=>fn());};
 h.finishAnimation=()=>activeAnimation?.({finished:true});
 h.unmount=()=>effects.forEach(e=>e?.cleanup?.());
 h.render();return h;
}
test('closing cancels pending opening frame; animation then native dismissal precede navigation',()=>{
 const h=sheetHarness();const staleFrame=[...h.frames.values()][0];
 h.result.closeMembership(()=>h.opened++);h.result.closeMembership(()=>h.opened++);
 assert.equal(h.closed,1);assert.equal(h.frames.size,0);h.render();staleFrame();assert.equal(h.animations.length,1);
 h.result.finishMembershipDismissal();assert.equal(h.opened,0);assert.equal(h.mounted,true);
 h.finishAnimation();assert.equal(h.mounted,false);assert.equal(h.opened,0);h.render();h.result.finishMembershipDismissal();h.result.finishMembershipDismissal();assert.equal(h.opened,1);h.unmount();
});
test('closing interrupts opening; old completion cannot hide a reopened sheet or navigate',()=>{
 const h=sheetHarness();h.flushFrame();const opening=h.animations[0];h.result.closeMembership(()=>h.opened++);h.render();const closing=h.animations.at(-1),oldDismiss=h.result.finishMembershipDismissal;
 opening({finished:true});assert.equal(h.mounted,true);h.visible=true;h.render();closing({finished:true});oldDismiss();assert.equal(h.mounted,true);assert.equal(h.opened,0);assert.equal(h.pending.current,null);h.unmount();
});
test('late animation and dismissal after account change or unmount cannot navigate',()=>{
 for(const mode of ['account','unmount']) {
  const h=sheetHarness();h.result.closeMembership(()=>h.opened++);h.render();const closing=h.animations.at(-1),dismiss=h.result.finishMembershipDismissal;
  if(mode==='account'){h.owner={owner:'b'};h.render();}else h.unmount();
  closing({finished:true});dismiss();assert.equal(h.opened,0);assert.equal(h.mounted,true);if(mode==='account')h.unmount();
 }
});
test('Dad Days recognises only confirmed quota errors',()=>{
 // The screen now reads the typed request error (lib/dadDaysRequest.ts) instead of the raw response body.
 const source=read('screens/subscreens/DadDaysSearchScreen.tsx');const condition=source.match(/if \((error instanceof DadDaysRequestError && error\.status === 403 && error\.code === 'search_limit_reached')\)/)?.[1];assert.ok(condition);
 class DadDaysRequestError { constructor(code,status){this.code=code;this.status=status;} }
 for(const [status,code,want] of [[403,'search_limit_reached',true],[403,'forbidden',false],[401,'Unauthorized',false],[503,'allowance_unavailable',false],[500,'search_limit_reached',false]])
  assert.equal(vm.runInNewContext(condition,{DadDaysRequestError,error:new DadDaysRequestError(code,status)}),want,`${status} ${code}`);
 assert.equal(vm.runInNewContext(condition,{DadDaysRequestError,error:{status:403,code:'search_limit_reached'}}),false,'untyped errors never enter the upgrade branch');
 // The request layer refuses to report a quota failure that did not arrive as 403.
 assert.match(read('lib/dadDaysRequest.ts'),/code === 'search_limit_reached' && status !== 403 \? 'server_failed' : code/);
 assert.doesNotMatch(source,/FREE_LIMIT|requestMoment/);
});
test('existing purchase refresh, manual Back, offline and initial-route contracts remain wired',()=>{
 const pro=read('screens/subscreens/ProSubscriptionScreen.tsx');assert.match(pro,/refreshDashboardForUser\(user.id\)/);assert.match(pro,/useNativeSubscriptions\(user\?\.id, refreshEntitlement, purchaseRecovery\)/);assert.match(pro,/onPress=\{\(\) => \{ if \(navigation\.canGoBack\(\)\) navigation\.goBack\(\); \}\}/);
 assert.match(pro,/isOffline \? showOfflineAction\('subscriptions'\)/);assert.doesNotMatch(read('hooks/useNativeSubscriptions.ts'),/navigation\.(navigate|goBack|dispatch)/);
 assert.match(read('hooks/useDashboard.ts'),/refreshDashboardIfIdle\(userId\)/);assert.doesNotMatch(read('contexts/RootNavigator.tsx'),/initialRouteName=['"]ProSubscription/);
});

test('entry inventory preserves source IDs and explicit feature mappings',()=>{
 const cases=[
 ['screens/DashboardScreen.tsx',"'score', 'Understand your score', 'lock', 'score_insights'"],
 ['screens/DashboardScreen.tsx',"'streak_freeze', 'Freeze your streak once a week', 'lock'"],
 ['screens/FitnessScreen.tsx',"source: 'fitness_membership'"],
 ['screens/MindScreen.tsx',"'mind_plan', 'Personalised Mind Plan'"],
 ['screens/MindScreen.tsx',"'trends', 'Mood trends'"],
 ['screens/subscreens/AIWorkoutScreen.tsx',"'ai_workout', 'AI Workout'"],
 ['screens/subscreens/ActiveWorkoutScreen.tsx',"'ai_workout', 'AI Workout'"],
 ['screens/subscreens/MealPlannerScreen.tsx',"'meal_planner', 'Meal Planner'"],
 ['screens/subscreens/TDEECalculatorScreen.tsx',"'full_tdee', 'Full TDEE targets'"],
 ['screens/subscreens/MilestoneTrackerScreen.tsx',"'milestone_photos', 'Milestone photos and insights'"],
 ['screens/subscreens/ManualActivityHistoryScreen.tsx',"'progressTrends', 'Manual activity trends', user?.id, 'lock', 'trends'"],
 ['screens/subscreens/ProfileScreen.tsx',"source: 'profile_membership', context: 'Membership', feature: 'profile_membership'"],
 // Since f734767 the weekly report opens the paywall after native dismissal; same source ID and feature.
 ['screens/DashboardScreen.tsx',"openPro('weeklyReport', 'Your weekly report', 'lock', 'weekly_report')"],
 ['components/AccountSheet.tsx',"title: 'Membership'"],
 ['components/AccountSheet.tsx',"source: 'account_membership', feature: 'account_membership'"],
 ];
 // Formatting-insensitive: the same arguments must be present even when a call spans lines.
 for(const [path,text] of cases) assert.ok(read(path).replace(/\s+/g,' ').includes(text),`${path}: ${text}`);
 assert.match(read('screens/DashboardScreen.tsx'), /openPro\('checkIn', 'Personalised Mind Plan', 'cta', 'mind_plan'\)/);
 assert.match(read('screens/subscreens/DadDaysSearchScreen.tsx'), /source: 'dad_days_unlimited'/);
});


test('Dad Days keeps membership recovery separate from server search failures',()=>{
 const source=read('screens/subscreens/DadDaysSearchScreen.tsx');
 assert.doesNotMatch(source, /FREE_LIMIT|limitReached|searchesUsedLabel|requestMoment/);
 assert.match(source, /if \(dadDaysAccess === false\) \{\s*navigation.navigate\('ProSubscription',[^;]+;\s*return;/);
 assert.match(source, /error.code === 'search_limit_reached'\) \{\s*setSearchError\(error.message\)/);

 const branch=source.match(/if \(dadDaysAccess === false\) \{[\s\S]*?\n    \}/)?.[0];
 assert.ok(branch);
 for (const dadDaysAccess of [true, false, null]) {
   const routes=[];
   const result=vm.runInNewContext('(()=>{'+branch+';return "server";})()',{
     dadDaysAccess, navigation:{ navigate:(route,params)=>routes.push([route,params.source]) },
   });
   assert.deepEqual(routes, dadDaysAccess === false ? [['ProSubscription','dad_days_unlimited']] : []);
   assert.equal(result, dadDaysAccess === false ? undefined : 'server');
 }
});


test('automatic upgrade offers remain disabled regardless of account age', async () => {
  const h = providerHarness();
  const score = {
    ...request,
    id: 'score',
    feature: 'score_insights',
    trigger: 'automatic',
    lockTapped: false,
  };

  try {
    await h.settle();

    for (const today of ['2026-01-02', '2026-01-03', '2026-03-01']) {
      h.today = today;
      assert.equal(h.request(score), false);
    }

    assert.equal(h.request({ ...score, trigger: undefined }), false);
    assert.equal(h.events.some(([name]) =>
      name === 'upgrade_moment_shown' ||
      name === 'lock_tapped' ||
      name === 'paywall_opened'
    ), false);

    assert.equal(h.request({ ...score, trigger: 'explicit' }), true);
  } finally {
    h.unmount();
  }
});

test('Today and upgrade provider perform no automatic promotional eligibility reads', () => {
  const dashboard = read('screens/DashboardScreen.tsx');
  const provider = read('contexts/UpgradeMomentContext.tsx');

  assert.doesNotMatch(dashboard, /dadhealth_score_prompt_v1/);
  assert.doesNotMatch(dashboard, /trigger:\s*['"]automatic['"]/);
  assert.doesNotMatch(provider, /refreshEligibility|firstCheckIn/);
  assert.doesNotMatch(provider, /mood_logs|get_scoring_calendar/);
  assert.match(provider, /request\.trigger !== 'explicit'/);
});
