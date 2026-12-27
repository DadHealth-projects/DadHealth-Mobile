import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {StackRouter,StackActions} from '@react-navigation/routers';
import ts from 'typescript';

for (const path of ['/auth/v1/token?grant_type=password', '/auth/v1/logout']) {
 test(`auth transport does not cancel a pending ${path} request after six seconds`, async () => {
  const timers = new Map();
  let options, finish, requestSignal;
  const transport = (_url, init) => {
   requestSignal = init?.signal;
   return new Promise(resolve => { finish = resolve; });
  };
  load('lib/supabase.ts', {
   'react-native-url-polyfill/auto': {},
   'react-native': { AppState: { addEventListener() {} } },
   '@supabase/supabase-js': { createClient: (_url, _key, config) => { options = config; return {}; } },
   './secureStore': { SecureStoreAdapter: {} },
   './analyticsOccurrence': load('lib/analyticsOccurrence.ts', {}, {fetch:transport,URL,Headers}),
  }, {
   process: { env: { EXPO_PUBLIC_SUPABASE_URL: 'https://example.invalid', EXPO_PUBLIC_SUPABASE_ANON_KEY: 'test-only' } },
   fetch: transport, URL, AbortController,
   setTimeout: (callback, delay) => { const id = timers.size + 1; timers.set(id, { callback, delay }); return id; },
   clearTimeout: id => timers.delete(id),
  });
  const pending = (options.global?.fetch ?? transport)(`https://example.invalid${path}`, { method: 'POST' });
  for (const timer of timers.values()) if (timer.delay <= 6000) timer.callback();
  assert.notEqual(requestSignal?.aborted, true);
  const response = { ok: true };
  finish(response);
  assert.equal(await pending, response);
  assert.equal(options.auth.persistSession, true);
  assert.equal(options.auth.autoRefreshToken, true);
 });
}

function load(file,mocks,globals={}) {
 const exports={};vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../'+file,import.meta.url),'utf8'),
 {compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}}).outputText,
 {exports,process:{env:{}},...globals,require:n=>{assert.ok(n in mocks,n);return mocks[n];}});return exports;
}
function harness() {
 const h={slots:[],effects:[],index:0,dirty:false,requests:[],availability:{data:true,error:null},availabilityCalls:0};
 const same=(a,b)=>a&&b&&a.length===b.length&&a.every((v,i)=>Object.is(v,b[i]));
 const react={createContext:()=>({Provider:'Provider'}),useContext:()=>null,createElement:(_t,p)=>p,
 useRef:v=>{const i=h.index++;return h.slots[i]??(h.slots[i]={current:v});},
 useState:v=>{const i=h.index++;if(!(i in h.slots))h.slots[i]=v;return [h.slots[i],next=>{h.slots[i]=typeof next==='function'?next(h.slots[i]):next;h.dirty=true;}];},
 useMemo:(f,deps)=>{const i=h.index++,old=h.slots[i];if(!old||!same(old.deps,deps))h.slots[i]={deps,value:f()};return h.slots[i].value;},
 useEffect:(f,deps)=>{const i=h.index++,old=h.slots[i];if(!old||!same(old.deps,deps)){h.slots[i]={deps,cleanup:old?.cleanup};h.effects.push(()=>{h.slots[i].cleanup?.();h.slots[i].cleanup=f();});}}};
 react.useCallback=(f,d)=>react.useMemo(()=>f,d);react.default=react;
 const supabase={rpc:async name=>{assert.equal(name,'privacy_current_account_available');h.availabilityCalls++;return h.availability;},auth:{getSession:async()=>({data:{session:{user:{id:h.currentId}}}}),signOut:async()=>({error:Error('failed')}),onAuthStateChange:f=>{h.auth=f;return {data:{subscription:{unsubscribe(){}}}};}},from:()=>{
  const q={select:()=>q,eq:()=>q,maybeSingle:()=>new Promise(resolve=>h.requests.push(resolve))};return q;
 }};
 h.authApi=supabase.auth;
 const mod=load('contexts/AuthContext.tsx',{react,
  '../lib/accountPrivacyCleanup':{clearOnboardingDraft:async owner=>(h.cleared??=[]).push(owner)},
  'react-native': {
    Alert: { alert() {} },
    AppState: {
      addEventListener(event, listener) {
        assert.equal(event, 'change');
        h.foreground = listener;
        return {
          remove() {
            if (h.foreground === listener) h.foreground = null;
          }
        };
      }
    }
  },
  '../lib/nativeSubscriptions': {
    clearSubscriptionSnapshot() {
      h.subscriptionClears = (h.subscriptionClears ?? 0) + 1;
    }
  },
  '../lib/supabase':{supabase},'../lib/biometric':{},
 '../lib/analytics':{analyticsLifecycle:()=>()=>{}},
 '../lib/onboardingHandoff':h.handoff=load('lib/onboardingHandoff.ts',{}),
 '../components/settings/AccountPrivacySheet':{AccountPrivacyRecovery:()=>null},
 '../lib/onboarding':load('lib/onboarding.ts',{}),'../lib/offlineSync':{pauseAndClearOfflineUser:async()=>{},resumeOfflineSyncUser:id=>h.resumed=id},'../lib/healthSyncCore':{invalidateHealthSyncs(){}}});
 h.render=()=>{h.index=0;h.dirty=false;h.value=mod.AuthProvider({children:null}).value;h.effects.splice(0).forEach(f=>f());};
 h.flush=async()=>{for(let i=0;i<4;i++){await new Promise(r=>setImmediate(r));if(h.dirty)h.render();}};
 h.nextRequest=async()=>{
    for(let i=0;i<10 && !h.requests.length;i++){
      await new Promise(r=>setImmediate(r));
    }
    assert.ok(h.requests.length, 'Expected a pending profile request');
    return h.requests.shift();
  };
  h.signIn=id=>{h.currentId=id;h.auth('SIGNED_IN',id?{user:{id}}:null);h.render();};h.render();return h;
}
const complete={data:{goals:['health'],custody_pattern:'daily'},error:null};

test('verified save starts the tour immediately despite a stalled refresh, and its stale result cannot undo completion',async()=>{
 const h=harness();h.signIn('a');
 (await h.nextRequest())({data:null,error:null});await h.flush();
 const saved={user_id:'a',goals:['goal'],custody_pattern:'daily',kids_ages:['toddler_0_4'],onboarding_complete:true};
 const refresh=h.value.refreshOnboarding();
 const resolveOld=await h.nextRequest();await h.flush();
 assert.equal(h.value.onboardingLoading,true);
 const reads=h.availabilityCalls;
 const accept=h.value.acceptSavedOnboarding;
 assert.equal(accept(saved),true);
 await h.flush();
 assert.equal(h.value.onboardingComplete,true);
 assert.equal(h.value.onboardingLoading,false);
 assert.equal(h.handoff.firstRunTourPending('a'),true);
 assert.equal(h.handoff.initialCheckInPending('a'),true);
 assert.equal(h.availabilityCalls,reads);
 assert.equal(h.requests.length,0);
 resolveOld({data:{goals:[],custody_pattern:null},error:null});await refresh;await h.flush();
 assert.equal(h.value.onboardingComplete,true);
 assert.deepEqual(h.cleared,['a']);
 h.handoff.finishInitialCheckIn('a');
 assert.equal(accept(saved),true);assert.equal(h.value.acceptSavedOnboarding(saved),true);
 assert.equal(h.handoff.initialCheckInPending('a'),false);
});

test('incomplete, foreign and stale profile receipts cannot complete setup for another account',async()=>{
 const h=harness();h.signIn('a');(await h.nextRequest())({data:null,error:null});await h.flush();
 const accept=h.value.acceptSavedOnboarding;
 const saved={user_id:'a',goals:['goal'],custody_pattern:'daily',onboarding_complete:true};
 for(const change of [{user_id:'other'},{goals:[]},{custody_pattern:null},{onboarding_complete:false}]) {
   assert.equal(accept({...saved,...change}),false);
 }
 assert.equal(h.handoff.firstRunTourPending('a'),false);
 h.signIn('b');
 assert.equal(accept(saved),false);
 (await h.nextRequest())({data:null,error:null});await h.flush();
 assert.equal(h.value.onboardingComplete,false);
 assert.equal(h.handoff.firstRunTourPending('b'),false);
});

test('deletion-hidden profile never becomes fresh onboarding; unknown barrier fails closed',async()=>{
 for(const availability of [{data:false,error:null},{data:null,error:{code:'network'}}]) {
  const h=harness();h.availability=availability;h.signIn('deleting');
  await h.flush();
  assert.equal(h.requests.length,0);
  assert.equal(h.value.accountDeletionPending,availability.data===false);
  assert.equal(h.availabilityCalls,1);assert.equal(h.value.onboardingComplete,null);
  assert.equal(h.value.onboardingLoading,false);
 }
});
test('new and existing accounts pass availability checks before onboarding',async()=>{
 const h=harness();h.signIn('new');(await h.nextRequest())({data:null,error:null});await h.flush();
 assert.equal(h.value.onboardingComplete,false);
 h.signIn('existing');(await h.nextRequest())(complete);await h.flush();
 assert.equal(h.value.onboardingComplete,true);assert.equal(h.availabilityCalls,3);
});
test('profile failure stays unknown instead of forcing Welcome; successful retry resolves',async()=>{
 const h=harness();h.signIn('a');assert.equal(h.value.onboardingLoading,true);
 (await h.nextRequest())({data:null,error:{code:'network'}});await h.flush();
 assert.equal(h.value.onboardingComplete,null);assert.equal(h.value.onboardingLoading,false);
 const retry=h.value.refreshOnboarding();(await h.nextRequest())(complete);assert.equal(await retry,true);await h.flush();
 assert.equal(h.value.onboardingComplete,true);
});
test('failed refresh preserves the current account verified completion',async()=>{
 const h=harness();h.signIn('a');(await h.nextRequest())(complete);await h.flush();
 const retry=h.value.refreshOnboarding();(await h.nextRequest())({data:null,error:{code:'network'}});await retry;await h.flush();
 assert.equal(h.value.onboardingComplete,true);assert.equal(h.value.onboardingLoading,false);
});
test('old account responses cannot override the current account, and incomplete remains incomplete',async()=>{
 const h=harness();h.signIn('a');const old=(await h.nextRequest());h.signIn('b');
 (await h.nextRequest())({data:{goals:[],custody_pattern:null},error:null});await h.flush();
 old(complete);await h.flush();assert.equal(h.value.onboardingComplete,false);
 h.signIn(null);assert.equal(h.value.onboardingComplete,null);
});
test('newest onboarding request wins and unmount invalidates pending reads', async () => {
  const h = harness();

  h.signIn('a');
  const old = await h.nextRequest();

  const newer = h.value.refreshOnboarding();
  const resolveNewer = await h.nextRequest();

  resolveNewer(complete);
  assert.equal(await newer, true);
  await h.flush();

  old({data:null,error:null});
  await h.flush();
  assert.equal(h.value.onboardingComplete, true);

  const pending = h.value.refreshOnboarding();
  const resolvePending = await h.nextRequest();

  h.render();
  h.slots.forEach(slot => slot?.cleanup?.());
  h.dirty = false;

  resolvePending(complete);

  assert.equal(await pending, false);
  assert.equal(h.dirty, false);
});

test('Apple Health initial sync waits for idle and cleanup cancels it; foreground sync remains',()=>{
 let effect,idle,foreground,cancelled,removed=false,syncs=0,options=[];
 const mod=load('components/AppleHealthManager.tsx',{
 react:{useCallback:f=>f,useEffect:f=>effect=f},
 'react-native':{AppState:{addEventListener:(_e,f)=>{foreground=f;return {remove:()=>removed=true};}}},
 '../contexts/AuthContext':{useAuth:()=>({user:{id:'a'},onboardingComplete:true})},
 '../contexts/NetworkContext':{useNetworkStatus:()=>({isKnown:true,isOffline:false})},
 '../lib/appleHealth':{syncAppleHealthIfConnected:async(userId,opts)=>{assert.equal(userId,'a');options.push(opts);syncs++;}},
 },{requestIdleCallback:f=>{idle=f;return 7;},cancelIdleCallback:id=>cancelled=id});
 mod.default();const cleanup=effect();assert.equal(syncs,0);idle();assert.equal(syncs,1);
 foreground('active');assert.equal(syncs,2);assert.equal(options.length,2);assert.ok(options.every(o=>!o?.force&&o?.days===undefined));cleanup();assert.equal(cancelled,7);assert.equal(removed,true);
});

test('foreground confirmation before the write response hands off exactly once',async()=>{
 const h=harness();h.signIn('a');
 (await h.nextRequest())({data:null,error:null});await h.flush();
 const accept=h.value.acceptSavedOnboarding;
 const saved={user_id:'a',goals:['goal'],custody_pattern:'daily',onboarding_complete:true};
 const refresh=h.value.refreshOnboarding();
 (await h.nextRequest())({data:saved,error:null});await refresh;await h.flush();
 assert.equal(h.handoff.firstRunTourPending('a'),true);
 assert.equal(h.handoff.initialCheckInPending('a'),true);
 h.handoff.finishFirstRunTour('a');h.handoff.finishInitialCheckIn('a');
 assert.equal(accept(saved),true);await h.flush();
 assert.equal(h.handoff.firstRunTourPending('a'),false);
 assert.equal(h.handoff.initialCheckInPending('a'),false);
});

test('locked iOS session resumes on foreground without clearing credentials',async()=>{
 const listeners=new Set();
 const AppState={currentState:'background',addEventListener(_,fn){
  listeners.add(fn);return {remove:()=>listeners.delete(fn)};
 }};
 const values=new Map([['session.__active_v2','a'],['session.v2.a.__count','1'],['session.v2.a.0','saved']]);
 const reads=[];
 const {SecureStoreAdapter}=load('lib/secureStore.ts',{
  'react-native':{Platform:{OS:'ios'},AppState},
  'expo-secure-store':{WHEN_UNLOCKED_THIS_DEVICE_ONLY:1,getItemAsync:async(key,options)=>{
   assert.equal(options.keychainAccessible,1);
   reads.push(key);
   if(AppState.currentState!=='active')throw Error('User interaction is not allowed.');
   return values.get(key)??null;
  }},
 });
 const pending=SecureStoreAdapter.getItem('session');
 await new Promise(r=>setImmediate(r));
 assert.equal(listeners.size,1);
 listeners.forEach(fn=>fn('inactive'));
 assert.equal(reads.length,1);
 AppState.currentState='active';listeners.forEach(fn=>fn('active'));
 assert.equal(await pending,'saved');
 assert.equal(listeners.size,0);
 assert.equal(reads.filter(k=>k==='session.__active_v2').length,2);
});

test('unrelated and persistent Keychain errors remain visible without retry loops',async()=>{
 for(const [message,count] of [['Invalid key',1],['User interaction is not allowed.',2]]){
  let calls=0;
  const {SecureStoreAdapter}=load('lib/secureStore.ts',{
   'react-native':{Platform:{OS:'ios'},AppState:{currentState:'active'}},
   'expo-secure-store':{getItemAsync:async()=>{calls++;throw Error(message);}},
  });
  await assert.rejects(SecureStoreAdapter.getItem('session'),{message});
  assert.equal(calls,count);
 }
});

test('foreground refresh start and stop handle asynchronous lifecycle failures',async()=>{
 let change;
 const calls=[];
 const fail=async action=>{calls.push(action);throw Error('native failure');};
 load('lib/supabase.ts',{
  'react-native-url-polyfill/auto':{},'react-native':{AppState:{addEventListener:(_,fn)=>change=fn}},
  '@supabase/supabase-js':{createClient:()=>({auth:{startAutoRefresh:()=>fail('start'),stopAutoRefresh:()=>fail('stop')}})},
  './secureStore':{SecureStoreAdapter:{}},'./analyticsOccurrence':{},
 },{process:{env:{EXPO_PUBLIC_SUPABASE_URL:'https://example.invalid',EXPO_PUBLIC_SUPABASE_ANON_KEY:'test-only'}}});
 await change('background');await change('active');
 assert.deepEqual(calls,['stop','start']);
});

for(const provider of ['AppleHealth','HealthConnect']) test(provider+' automatic refresh respects connectivity and never forces',async()=>{
  let effect, offline=true, listener;
  const calls=[];
  const name=provider[0].toLowerCase()+provider.slice(1);
  const mod=load('components/'+provider+'Manager.tsx',{
    react:{useCallback:f=>f,useEffect:f=>effect=f},
    'react-native':{Platform:{OS:'android'},AppState:{addEventListener:(_,fn)=>{listener=fn;return {remove(){}}}}},
    '../contexts/AuthContext':{useAuth:()=>({user:{id:'a'},onboardingComplete:true})},
    '../contexts/NetworkContext':{useNetworkStatus:()=>({isKnown:true,isOffline:offline})},
    ['../lib/'+name]:{['sync'+provider+'IfConnected']:async(...args)=>calls.push(args)},
  },{requestIdleCallback:fn=>fn(),cancelIdleCallback(){}});
  mod.default();const cleanup=effect();
  assert.equal(calls.length,0);
  cleanup?.();offline=false;
  mod.default();effect();
  assert.equal(calls.length,1);
  listener('active');
  assert.equal(calls.length,2);
  assert.ok(calls.every(([id,opts])=>id==='a'&&!opts?.force));
});

test('failed logout resumes only verified same-owner sync and respects deletion barriers',async()=>{
  for(const variant of ['same','changed','deletion','unknown']){
    const h=harness();h.signIn('a');await h.flush();
    if(variant==='changed') h.currentId='b';
    if(variant==='deletion') h.availability={data:false};
    if(variant==='unknown') h.availability={error:Error('offline')};
    await h.value.signOut();
    assert.equal(h.resumed,variant==='same'?'a':undefined,variant);
  }
});

test('failed logout permits a single retry and confirmed logout removes the session',async()=>{
 const h=harness();h.signIn('owner-a');await h.flush();
 await h.value.signOut();await h.flush();
 assert.equal(h.value.session.user.id,'owner-a');
 let calls=0;
 h.authApi.signOut=async()=>{calls++;h.auth('SIGNED_OUT',null);return {error:null};};
 await Promise.all([h.value.signOut(),h.value.signOut()]);await h.flush();
 assert.equal(calls,1);assert.equal(h.value.session,null);
});

test('gated logout unregisters Settings, purchase and protected destinations; legacy guests retain Tabs',()=>{
 let confirmation,back=true,pops=0;
 const auth={session:null,user:null,onboardingComplete:null,signOut(){auth.session=auth.user=null;}};
 const navigation={canGoBack:()=>back,goBack(){pops++;back=false;}};
 let access=null;
 const react={useCallback:f=>f,createElement:(type,props,...children)=>({type,props,children}),useEffect(){},useLayoutEffect(){},useRef:current=>({current}),useState:v=>[v===null?null:v,()=>{}]};
 react.default=react;
 const mocks=new Proxy({react,
  'react-native':{Alert:{alert:(_,message,buttons)=>{confirmation=buttons;}}},
  '@react-navigation/native':{useNavigation:()=>navigation,useFocusEffect(){}},
  '../../contexts/AuthContext':{useAuth:()=>auth},
  '../../components/ui/StackHeader':{__esModule:true,default:'Header'},'../theme':{colors:{}},'./AuthContext':{useAuth:()=>auth},'../contexts/AuthContext':{useAuth:()=>auth},
  '../components/BiometricEnrollmentModal':{BiometricPresentationContext:{Provider:'Provider'}},
  '../navigation/AppNavigator':{__esModule:true,default:'AppNavigator'},
  '@react-navigation/native-stack':{createNativeStackNavigator:()=>({Navigator:'Stack',Screen:'Route',Group:'Group'})}
 },{has:()=>true,get:(o,k)=>o[k]??{}});
 const settings=load('screens/subscreens/SettingsScreen.tsx',mocks).default;
 const root=load('contexts/RootNavigator.tsx',mocks).default;
 const app=load('navigation/AppNavigator.tsx',mocks).default;
 function nodes(tree){return tree&&typeof tree==='object'?[tree,...tree.children.flatMap(nodes)]:[];}
 let initial;
 function render(gateEnabled=true){
   let slot=0;
   react.useState=v=>[++slot===6?access:v,()=>{}];
   const nav=nodes(root({gateEnabled})).find(n=>n.type==='AppNavigator');
   if(!nav)return [];
   const stack=nodes(app(nav.props));
   const routes=stack.filter(n=>n.type==='Route').map(n=>n.props.name);
   initial=stack.find(n=>n.type==='Stack').props.initialRouteName;
   assert.ok(routes.includes(initial));
   return routes;
 }
 function stack(previous){
   const routeNames=render();
   const options={routeNames,routeParamList:{},routeGetIdList:{},routeKeyChanges:[]};
   const router=StackRouter({initialRouteName:initial});
   const state=previous ? router.getStateForRouteNamesChange(previous,options) : router.getInitialState(options);
   return {state,push:name=>router.getStateForAction(state,StackActions.push(name),options),
     pop:current=>router.getStateForAction(current,StackActions.pop(1),options)};
 }
 function directoryRoundTrip(stack,origin){
   const opened=stack.push('TherapistDirectory');
   assert.deepEqual(opened.routes.map(r=>r.name),[origin,'TherapistDirectory']);
   assert.deepEqual(stack.pop(opened).routes,stack.state.routes,'same route and key after Back');
 }
 assert.ok(render(false).includes('Tabs'));
 assert.ok(!render(false).includes('TherapistDirectory'));
 assert.deepEqual(render().sort(),['GuestTabs','Login','TermsPrivacy']);
 const guest=stack();
 assert.deepEqual(guest.state.routes.map(r=>r.name),['GuestTabs']);
 const login=guest.push('Login');
 assert.deepEqual(login.routes.map(r=>r.name),['GuestTabs','Login']);
 assert.equal(guest.push('TherapistDirectory'),null);
 assert.equal(guest.push('Settings'),null);
 assert.equal(guest.push('MembershipRecovery'),null);
 auth.session={user:auth.user={id:'a'}};auth.onboardingComplete=false;
 assert.ok(render().includes('Welcome'));assert.ok(!render().includes('Tabs'));
 directoryRoundTrip(stack(),'Welcome');
 auth.onboardingComplete=true;
 assert.deepEqual(render(),[]);
 access={owner:'a',mode:'recovery'};
 assert.ok(render().includes('RecoverySettings'));
 const recovery=stack();
 directoryRoundTrip(recovery,'MembershipRecovery');
 assert.equal(recovery.push('Tabs'),null);
 assert.equal(recovery.push('CommunityPostThread'),null);
 const history=recovery.push('RecoverySettings');
 assert.equal(history.routes.at(-1).name,'RecoverySettings');
 assert.ok(!render().includes('Tabs')&&!render().includes('CommunityPostThread'));
 const page=settings({membershipRecovery:true});
 const dismiss=page.props.header.props.onBack;
 dismiss();dismiss();assert.equal(pops,1);
 assert.equal(settings({membershipRecovery:true}).props.header.props.onBack,undefined);
 back=true;
 nodes(page).find(n=>n.props?.title==='Sign out').props.onPress();
 assert.equal(auth.user.id,'a');
 confirmation.find(btn=>btn.style==='destructive').onPress();
 const loggedOut=stack(history);
 assert.deepEqual(loggedOut.state.routes.map(r=>r.name),['GuestTabs']);
 assert.equal(loggedOut.push('RecoverySettings'),null);
 assert.deepEqual(render().sort(),['GuestTabs','Login','TermsPrivacy']);
 auth.session={user:auth.user={id:'b'}};
 assert.deepEqual(render(),[]);
 access={owner:'b',mode:'recovery'};
 const restored=stack(loggedOut.push('Login'));
 assert.equal(restored.state.routes[0].name,'MembershipRecovery');
 assert.equal(restored.state.routes.length,1);
 access={owner:'b',mode:'member'};
 directoryRoundTrip(stack(),'Tabs');
 assert.deepEqual(stack(restored.state).state.routes.map(r=>r.name),['Tabs']);
 assert.deepEqual(stack(login).state.routes.map(r=>r.name),['Tabs'],'returning verified member');
 assert.deepEqual(stack(history).state.routes.map(r=>r.name),['Tabs'],'new owner has no previous Settings route');
 assert.ok(render().includes('Tabs'));
});
