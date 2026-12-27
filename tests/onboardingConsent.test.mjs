import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {randomUUID} from 'node:crypto';
const read=p=>readFileSync(p,'utf8');
function load(p,mocks={},globals={}) { const exports={}; vm.runInNewContext(ts.transpileModule(read(p),{fileName:p,compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,target:ts.ScriptTarget.ES2022,esModuleInterop:false}}).outputText,
 {exports,Date,AbortController,setTimeout,clearTimeout,...globals,require:n=>{assert.ok(n in mocks,n);return mocks[n];}});return exports; }
const onboarding=load('lib/onboarding.ts');
const handoff=load('lib/onboardingHandoff.ts');
function renderHarness() {
 const h={slots:[],index:0,effects:[],dirty:false};
 const same=(a,b)=>a&&b&&a.length===b.length&&a.every((v,i)=>Object.is(v,b[i]));
 h.react={createElement:(type,props,...children)=>({type,props:props??{},children:children.flat(Infinity)}),
 useRef:v=>{const i=h.index++;return h.slots[i]??(h.slots[i]={current:v});},
 useState:v=>{const i=h.index++;if(!(i in h.slots))h.slots[i]=typeof v==='function'?v():v;return [h.slots[i],n=>{h.slots[i]=typeof n==='function'?n(h.slots[i]):n;h.dirty=true;}];},
 useEffect:(f,deps)=>{const i=h.index++,old=h.slots[i];if(!old||!same(old.deps,deps)){h.slots[i]={deps,cleanup:old?.cleanup};h.effects.push(()=>{h.slots[i].cleanup?.();h.slots[i].cleanup=f();});}}};
 h.react.default=h.react;
 h.render=()=>{h.index=0;h.dirty=false;h.value=h.run();h.effects.splice(0).forEach(f=>f());};
 h.flush=async()=>{for(let i=0;i<8;i++){await new Promise(r=>setImmediate(r));if(h.dirty)h.render();}};
 h.unmount=()=>h.slots.forEach(s=>s?.cleanup?.());
 return h;
}
function nodes(root,type) {if(!root||typeof root!=='object')return [];return [...(root.type===type?[root]:[]),...(root.children??[]).flatMap(c=>nodes(c,type))];}
test('canonical ages use youngest known band; unknown/no children never become primary; completed accounts remain complete',()=>{
 for(const [ages,want] of [[[],null],[null,null],[['unknown'],null],[['primary_5_11','unknown'],null],[['teen_12_plus','toddler_0_4'],'toddler'],[['adult_18_plus','primary_5_11'],'primary'],[['adult_18_plus'],'teen']])assert.equal(onboarding.youngestChildBand(ages),want);
 assert.equal(onboarding.isOnboardingComplete({goals:['saved'],custody_pattern:'daily'}),true);
 assert.equal(onboarding.isOnboardingComplete({goals:['saved'],custody_pattern:'no_children'}),true);
 assert.equal(onboarding.LEGACY_CUSTODY_MAP.no_children,'no_children');
});
test('progress restores profile/draft, preserves unknown saved ages and rejects old account responses',async()=>{
 const h=renderHarness();let owner='a';const requests=[],writes=[];
 const q={select:()=>q,eq:()=>q,maybeSingle:()=>new Promise(resolve=>requests.push(resolve))};
 const hook=load('hooks/useOnboardingProgress.ts',{react:h.react,...restoreLifecycleMocks(),'../lib/supabase':{supabase:{from:()=>q}},'../lib/accountPrivacyCleanup':{
 readOwnerSecret:async id=>id==='a'?JSON.stringify({goals:['draft'],revision:null}):null,
 writeOwnerSecret:async(...args)=>writes.push(args),
 }}).default;
 h.run=()=>hook(owner);h.render();requests.shift()({data:{goals:['saved'],custody_pattern:'split',kids_ages:['legacy-value']}});await h.flush();
 assert.deepEqual(JSON.parse(JSON.stringify(h.value.choices)),{goals:['draft'],custody:'split',ages:['legacy-value']});
 h.value.change({ages:['toddler_0_4','teen_12_plus']});await h.flush();assert.equal(writes[0][0],'a');assert.ok(writes[0][1].endsWith('.a'));
 owner='b';h.render();assert.equal(h.value.ready,false);
 owner='c';h.render();requests.shift()({data:{goals:['b'],kids_ages:['primary_5_11']}});await h.flush();assert.equal(h.value.ready,false);
 requests.shift()({data:{goals:['c'],custody_pattern:'no_children',kids_ages:[]}});await h.flush();assert.equal(h.value.choices.goals[0],'c');
});
test('failed progress read never authorises an empty overwrite',async()=>{
 const h=renderHarness();let writes=0;const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({error:{code:'network'}})};
 const hook=load('hooks/useOnboardingProgress.ts',{react:h.react,...restoreLifecycleMocks(),'../lib/supabase':{supabase:{from:()=>q}},'../lib/accountPrivacyCleanup':{readOwnerSecret:async()=>null,writeOwnerSecret:async()=>writes++}}).default;
 h.run=()=>hook('a');h.render();await h.flush();assert.equal(h.value.ready,false);assert.ok(h.value.error);h.value.change({goals:['x']});assert.equal(writes,0);
});
test('initial check-in blocks upgrades only for its owner and ends on dismissal, not reopening on account return',()=>{
 handoff.setupOwner('a',false);assert.equal(handoff.setupBlocksUpgrade('a'),true);
 handoff.beginInitialCheckIn('a');handoff.setupOwner('a',true);assert.equal(handoff.initialCheckInPending('a'),true);
 handoff.finishInitialCheckIn('b');assert.equal(handoff.setupBlocksUpgrade('a'),true);
 handoff.finishInitialCheckIn('a');assert.equal(handoff.setupBlocksUpgrade('a'),false);
 handoff.setupOwner('b',true);assert.equal(handoff.initialCheckInPending('b'),false);
 handoff.setupOwner('a',true);assert.equal(handoff.initialCheckInPending('a'),false);
});
test('explicit consent persists/restarts, cannot backfill earlier events, regrant refreshes occurrence scope',async()=>{
 const contract=load('lib/analyticsContract.ts');const {createAnalyticsQueue}=load('lib/analyticsQueue.ts',{'./analyticsContract':contract});
 let saved=null,scopes=[];const d={credential:async(owner,previous)=>({owner,consent:previous?.consent??randomUUID(),secret:previous?.secret??randomUUID()+randomUUID(),expiresAt:new Date(Date.now()+30*86400000).toISOString()}),read:async()=>saved,write:async v=>saved=v,random:randomUUID,now:Date.now,send:async()=> 'later',withdraw:async()=>false,scopesChanged:s=>scopes=s};
 let q=createAnalyticsQueue(d);assert.equal(await q.consentGranted('a'),false);
 await q.capture('app_opened',{},'a');await q.consent('a',true);assert.equal(JSON.parse(saved).queue.length,0);
 assert.equal(await q.consentGranted('a'),true);await q.capture('app_opened',{},'a');
 q=createAnalyticsQueue(d);assert.equal(await q.consentGranted('a'),true);assert.equal(await q.consentGranted('b'),false);
 await q.consent('a',false);assert.equal(JSON.parse(saved).queue.length,0);assert.equal(scopes.length,0);assert.equal(JSON.parse(saved).revoked.length,1);
 await q.consent('a',true);assert.equal(scopes.length,1);assert.equal(scopes[0].owner,'a');
});
test('consent switch remains default off until read; grant confirmation is owner-bound',async()=>{
 const h=renderHarness();let owner='a',resolveRead,resolveWrite;const grants=[];
 const C=load('components/AnalyticsConsentControl.tsx',{react:h.react,'react-native':{View:'View',Text:'Text',Pressable:'Pressable',Switch:'Switch'},
 '@react-navigation/native':{useNavigation:()=>({navigate(){}})},'../theme':{colors:{lime:'lime'}},
 '../lib/analytics':{getAnalyticsConsentStatus:()=>new Promise(r=>resolveRead=value=>r({granted:value,ready:value})),setAnalyticsConsent:()=>new Promise(r=>resolveWrite=r)}}).default;
 h.run=()=>C({owner,onGranted:()=>grants.push(owner)});h.render();assert.equal(nodes(h.value,'Switch')[0].props.value,false);assert.equal(nodes(h.value,'Switch')[0].props.disabled,true);
 resolveRead(false);await h.flush();nodes(h.value,'Switch')[0].props.onValueChange(true);await h.flush();assert.equal(nodes(h.value,'Switch')[0].props.value,false);
 owner='b';h.render();resolveWrite();await h.flush();resolveRead(true);await h.flush();assert.equal(grants.length,0);
});
test('family no-children save confirms empty ages before one check-in handoff, duplicate taps cannot submit twice',async()=>{
 const h=renderHarness();let owner='a',finish,refreshes=0;const calls=[],nav=[];
 const q={upsert:p=>{calls.push(p);return q;},select:fields=>{assert.ok(fields.split(',').includes('user_id'));return q;},eq:()=>q,maybeSingle:async()=>({data:null}),abortSignal:()=>q,single:()=>new Promise(r=>finish=r)};
 const choices={goals:[onboarding.GOALS[0].title],custody:'no_children',ages:['primary_5_11']};
 const C=load('screens/subscreens/OnboardingCustodyScreen.tsx',{
 react:h.react,'@expo/vector-icons':{Feather:'Feather'},'react-native':{View:'View',Text:'Text',Pressable:'Pressable',ScrollView:'ScrollView'},'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'},
 '../../components/Card':{default:'Card'},'../../components/FadeInView':{default:'FadeInView'},'../../components/LimeButton':{default:'Button'},
 '../../contexts/AuthContext':{useAuth:()=>({user:{id:owner},refreshOnboarding:()=>{refreshes++;return new Promise(()=>{});},acceptSavedOnboarding:row=>{nav.push(['handoff',row.user_id]);return true;}})},'../../lib/onboarding':onboarding,
 '../../components/ui/MessageModal':{default:'MessageModal'},'../../components/ui/StackHeader':{default:'Header'},'../../components/ui/PillButton':{default:'PillButton'},
 '../../lib/supabase':{supabase:{from:()=>q}},'../../theme':{colors:{dark:'#000'}}}).default;
 const pendingSaveOwner={current:null};
 h.run=()=>C({navigation:{reset:v=>nav.push(['reset',v])},progress:{pendingSaveOwner,choices,ready:true,error:'',change(){}}});h.render();
 const press=nodes(h.value,'Button')[0].props.onPress;const first=press();await press();assert.equal(calls.length,1);assert.equal(calls[0].custody_pattern,'no_children');assert.equal(calls[0].kids_ages.length,0);assert.equal(nav.length,0);
 finish({data:{user_id:'a',goals:[onboarding.GOALS[0].title],custody_pattern:'no_children',kids_ages:[],onboarding_complete:true}});
 await h.flush();assert.equal(refreshes,0);await first;
 assert.equal(nodes(h.value,'Button')[0].props.loading,false);
 await press();assert.equal(calls.length,1);
 assert.deepEqual(nav,[['handoff','a']]);
 nav.length=0;owner='b';h.render();const pending=nodes(h.value,'Button')[0].props.onPress();owner='c';h.render();
 finish({data:{user_id:'b',goals:[onboarding.GOALS[0].title],custody_pattern:'no_children',kids_ages:[],onboarding_complete:true}});await pending;await h.flush();assert.equal(nav.length,0);
 const mismatch=nodes(h.value,'Button')[0].props.onPress();
 finish({data:{...calls.at(-1),user_id:'other'}});await mismatch;await h.flush();assert.equal(nav.length,0);
 const failed=nodes(h.value,'Button')[0].props.onPress();await h.flush();finish({error:{code:'42501'}});await failed;await h.flush();assert.equal(nav.length,0);
 assert.match(nodes(h.value,'MessageModal')[0].props.message,/Permission denied while saving/);
 assert.equal(nodes(h.value,'Button')[0].props.loading,false);
 assert.equal(choices.custody,'no_children');
 assert.equal(calls.length,4);
 const retry=nodes(h.value,'Button')[0].props.onPress();await h.flush();finish({data:calls.at(-1)});await retry;await h.flush();
 assert.deepEqual(nav,[['handoff','c']]);

});
for(const committed of [false,true]) test(committed ? 'retry reconciles a committed save without a second write' : 'a stalled upsert releases Saving, keeps daily answers and ignores a late receipt after retry',async()=>{
 const h=renderHarness(),writes=[],accepted=[];
 const choices={goals:[onboarding.GOALS[0].title],custody:'daily',ages:['toddler_0_4']};
 let expire, timerCleared=false;
 const supabase={from(){
   const write={};
   const query={
     eq:()=>query,maybeSingle:async()=>({data:committed?writes[0].payload:null}),
     upsert:payload=>{writes.push(write);write.payload=payload;return query;},
     select:()=>query,
     abortSignal:signal=>{write.signal=signal;return query;},
     single:()=>new Promise(resolve=>{write.finish=()=>resolve({data:write.payload});}),
   };
   return query;
 }};
 const C=load('screens/subscreens/OnboardingCustodyScreen.tsx',{
   react:h.react,'@expo/vector-icons':{Feather:'Feather'},
   'react-native':{View:'View',Text:'Text',Pressable:'Pressable',ScrollView:'ScrollView'},
   'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'},
   '../../components/Card':{default:'Card'},'../../components/FadeInView':{default:'FadeInView'},'../../components/LimeButton':{default:'Button'},
   '../../contexts/AuthContext':{useAuth:()=>({user:{id:'a'},acceptSavedOnboarding:row=>{accepted.push(row);return true;}})},
   '../../lib/onboarding':onboarding,'../../lib/supabase':{supabase},
 '../../components/ui/MessageModal':{default:'MessageModal'},'../../components/ui/StackHeader':{default:'Header'},'../../components/ui/PillButton':{default:'PillButton'},
   '../../theme':{colors:{dark:'#000',lime:'lime',text:'white'}},
 },{
   setTimeout:(fn,ms)=>{assert.equal(ms,15000);expire=fn;timerCleared=false;return 1;},
   clearTimeout:id=>{assert.equal(id,1);timerCleared=true;},
 }).default;
 const pendingSaveOwner={current:null};
 h.run=()=>C({navigation:{},progress:{pendingSaveOwner,choices,ready:true,error:'',change(){}}});h.render();
 const button=()=>nodes(h.value,'Button')[0].props;
 const pending=button().onPress();await h.flush();
 assert.equal(button().loading,true);
 expire();await pending;await h.flush();
 assert.equal(writes[0].signal.aborted,true);
 assert.equal(button().loading,false);
 assert.match(nodes(h.value,'MessageModal')[0].props.message,/confirm your save/);
 assert.equal(writes.length,1);
 const retry=button().onPress();
 writes[0].finish();await h.flush();
 if(committed){await retry;assert.equal(writes.length,1);assert.deepEqual(accepted,[writes[0].payload]);assert.equal(button().loading,false);return;}
 assert.equal(accepted.length,0);
 assert.equal(button().loading,true);
 assert.equal(writes[1].payload.custody_pattern,'daily');
 assert.deepEqual(Array.from(writes[1].payload.kids_ages),['toddler_0_4']);
 writes[1].finish();await retry;await h.flush();
 assert.deepEqual(accepted,[writes[1].payload]);
 assert.equal(timerCleared,true);
 assert.equal(button().loading,false);
});

test('onboarding retains existing completion and registered owner draft cleanup',()=>{
 const welcome=read('screens/subscreens/WelcomeScreen.tsx'),goals=read('screens/subscreens/OnboardingGoalsScreen.tsx'),family=read('screens/subscreens/OnboardingCustodyScreen.tsx');
 assert.match(welcome,/navigate\('OnboardingGoals'\)/);assert.doesNotMatch(goals,/supabase|navigation\.replace/);assert.match(goals,/navigate\('OnboardingCustody'/);assert.doesNotMatch(family,/navigation\.reset\(|CommonActions\.reset\(/);
 assert.match(family,/acceptSavedOnboarding\(savedProfile\)/);
 assert.doesNotMatch(family,/refreshOnboarding/);
 const auth=read('contexts/AuthContext.tsx');
 assert.match(auth,/applyOnboarding\(owner, true\)/);
 assert.match(auth,/if \(complete && verifiedCompletion.current === false\) beginInitialCheckIn\(owner\);\s*verifiedCompletion.current = complete;\s*setOnboarding\(\{ owner, complete, loading: false \}\)/);
 const navigator=read('navigation/AppNavigator.tsx'),flow=read('screens/subscreens/OnboardingFlowScreen.tsx');
 assert.match(navigator,/<OnboardingProgressProvider owner=\{setupOwner\}>/);
 assert.match(navigator,/name="Welcome" component=\{OnboardingFlowScreen\}/);
 assert.match(flow,/const progress = useSharedOnboardingProgress\(\)/);
 for(const screen of ['OnboardingGoalsScreen','OnboardingCustodyScreen']){
   assert.ok(flow.includes('<'+screen+' progress={progress}'));
 }
 assert.match(read('contexts/RootNavigator.tsx'),/initialRouteName=\{isOnboarding \? 'Welcome' : 'Tabs'\}/);
 for(const source of [welcome,goals,family])assert.doesNotMatch(source,/navigate\('ProSubscription'/);
 const dashboard=read('screens/DashboardScreen.tsx');assert.equal((dashboard.match(/<DailyCheckInModal/g)??[]).length,1);assert.match(dashboard,/finishInitialCheckIn\(user.id\)/);
 assert.match(read('hooks/useOnboardingProgress.ts'),/writeOwnerSecret/);assert.match(read('lib/accountPrivacyCleanup.ts'),/registerOwnerKey/);
});

test('actual Dad Days default callback preserves explicit choices and ignores account-switched responses',async()=>{
 const text=read('screens/subscreens/DadDaysSearchScreen.tsx');
 const ast=ts.createSourceFile('screen.tsx',text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);let callback;
 function visit(node){if(ts.isVariableDeclaration(node)&&node.name.getText(ast)==='loadAccess')callback=node.initializer.arguments[0].getText(ast);ts.forEachChild(node,visit);}visit(ast);assert.ok(callback);
 const emitted=ts.transpileModule(`exports.run = ${callback}`,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const values=[],requestId={current:0},ageOwner={current:'a'},ageChosen={current:false};let respond;
 const exports={};vm.runInNewContext(emitted,{exports,accessRequestId:requestId,activeAccess:{current:null},setAgeLookupFailed(){},ageOwner,ageChosen,user:{id:'a'},session:{access_token:'fixture'},isOffline:false,WEB_URL:'https://example.invalid',AGES:[{value:'toddler'},{value:'primary'},{value:'teen'}],
 dadDaysRequest:()=>new Promise(r=>respond=r),DadDaysRequestError:Error,setSearchError(){},setAllowanceOwner:id=>assert.equal(id,ageOwner.current),setAccessReady(){},setIsPro(){},setSearchesUsed(){},setChildAge:v=>values.push(v)});
 const response={ok:true,json:async()=>({isPro:false,searchesUsed:0,limit:3,childAge:'toddler'})};
 const first=exports.run();ageChosen.current=true;respond(await response.json());await first;assert.deepEqual(values,[]);
 ageChosen.current=false;const second=exports.run();ageOwner.current='b';respond(await response.json());await second;assert.deepEqual(values,[]);
 ageOwner.current='a';const third=exports.run();respond(await response.json());await third;assert.deepEqual(values,['toddler']);
 const missing=exports.run();respond({isPro:false,searchesUsed:0,limit:3,childAge:null});await missing;assert.deepEqual(values,['toddler',null]);
});

function restoreLifecycleMocks() {
 const apps=new Set(),networks=new Set();
 return {
  'react-native':{AppState:{addEventListener:(_event,listener)=>{apps.add(listener);return {remove:()=>apps.delete(listener)};}}},
  '@react-native-community/netinfo':{default:{addEventListener:listener=>{networks.add(listener);return ()=>networks.delete(listener);}}},
  apps,networks,
 };
}
test('stalled setup restore allows manual retry and late completion cannot replace answers',async()=>{
 const h=renderHarness(),reads=[],timers=new Set();
 const q={select:()=>q,eq:()=>q,maybeSingle:()=>new Promise(resolve=>reads.push(resolve))};
 const hook=load('hooks/useOnboardingProgress.ts',{react:h.react,...restoreLifecycleMocks(),
  '../lib/supabase':{supabase:{from:()=>q}},'../lib/accountPrivacyCleanup':{readOwnerSecret:async()=>null,writeOwnerSecret:async()=>{}}
 },{setTimeout:fn=>{timers.add(fn);return fn;},clearTimeout:id=>timers.delete(id)}).default;
 h.run=()=>hook('owner');h.render();await h.flush();
 for(const fn of timers)fn();await h.flush();
 assert.ok(h.value.error);assert.equal(h.value.ready,false);
 h.value.retry();await h.flush();
 reads[1]({data:{goals:['saved']}});await h.flush();
 assert.equal(h.value.ready,true);assert.equal(h.value.error,'');
 reads[0]({data:{goals:['late']}});await h.flush();
 assert.equal(h.value.choices.goals[0],'saved');assert.equal(timers.size,0);h.unmount();
});

test('failed onboarding restoration recovers on reconnect and foreground, then unsubscribes',async()=>{
 const h=renderHarness(),lifecycle=restoreLifecycleMocks();let calls=0,succeed=false;
 const q={select:()=>q,eq:()=>q,maybeSingle:async()=>{calls++;return succeed?{data:{goals:['saved'],custody_pattern:'no_children',kids_ages:[]}}:{error:{code:'network'}};}};
 const hook=load('hooks/useOnboardingProgress.ts',{react:h.react,...lifecycle,'../lib/supabase':{supabase:{from:()=>q}},'../lib/accountPrivacyCleanup':{readOwnerSecret:async()=>null,writeOwnerSecret:async()=>{}}}).default;
 h.run=()=>hook('a');h.render();await h.flush();assert.equal(calls,1);assert.equal(h.value.ready,false);
 for(const f of lifecycle.networks)f({isConnected:true,isInternetReachable:true});await h.flush();assert.equal(calls,1);
 for(const f of lifecycle.networks)f({isConnected:false});
 for(const f of lifecycle.networks)f({isConnected:true,isInternetReachable:true});await h.flush();assert.equal(calls,2);assert.equal(h.value.ready,false);
 for(const f of lifecycle.apps)f('background');await h.flush();assert.equal(calls,2);
 succeed=true;for(const f of lifecycle.apps)f('active');await h.flush();assert.equal(calls,3);assert.equal(h.value.ready,true);assert.equal(h.value.choices.goals[0],'saved');
 assert.equal(lifecycle.apps.size,0);assert.equal(lifecycle.networks.size,0);h.unmount();
});

test('family controls expose radios and checkboxes, preserve multi-select ages and save exact values',async()=>{
 const h=renderHarness(),choices={goals:[onboarding.GOALS[0].title],custody:'daily',ages:['primary_5_11']},saved=[];
 const q={upsert:p=>{saved.push(p);return q;},select:()=>q,abortSignal:()=>q,single:async()=>({data:{...saved.at(-1)}})};
 const C=load('screens/subscreens/OnboardingCustodyScreen.tsx',{
 react:h.react,'@expo/vector-icons':{Feather:'Feather'},'react-native':{View:'View',Text:'Text',Pressable:'Pressable',ScrollView:'ScrollView'},'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'},
 '../../components/Card':{default:'Card'},'../../components/FadeInView':{default:'FadeInView'},'../../components/LimeButton':{default:'Button'},
 '../../contexts/AuthContext':{useAuth:()=>({user:{id:'a'},acceptSavedOnboarding:()=>true})},'../../lib/onboarding':onboarding,
 '../../components/ui/MessageModal':{default:'MessageModal'},'../../components/ui/StackHeader':{default:'Header'},'../../components/ui/PillButton':{default:'PillButton'},
 '../../lib/supabase':{supabase:{from:()=>q}},'../../theme':{colors:{dark:'#000',lime:'lime',text:'white'}}}).default;
 const pendingSaveOwner={current:null};
 h.run=()=>C({navigation:{reset(){}},progress:{pendingSaveOwner,choices,ready:true,error:'',change:p=>{Object.assign(choices,p);h.dirty=true;}}});h.render();
 let controls=nodes(h.value,'Pressable');
 assert.equal(controls.filter(n=>n.props.accessibilityRole==='radio'&&n.props.accessibilityState.checked).length,1);
 assert.ok(nodes(h.value,'Feather').some(n=>n.props.name==='check-circle'));
 assert.ok(nodes(h.value,'Feather').some(n=>n.props.name==='square'));
 controls.filter(n=>n.props.accessibilityRole==='checkbox')[0].props.onPress();await h.flush();
 assert.equal(choices.ages.length,2);assert.equal(choices.ages[0],'primary_5_11');assert.equal(choices.ages[1],'toddler_0_4');
 assert.equal(nodes(h.value,'Feather').filter(n=>n.props.name==='check-square').length,2);
 await nodes(h.value,'Button')[0].props.onPress();assert.deepEqual(Array.from(saved[0].kids_ages),['primary_5_11','toddler_0_4']);
 choices.custody='no_children';h.render();assert.equal(nodes(h.value,'Pressable').filter(n=>n.props.accessibilityRole==='checkbox').length,0);
 assert.ok(nodes(h.value,'ScrollView').flatMap(n=>nodes(n,'Button')).some(n=>n.props.label==='Continue'));
});

test('welcome places optional consent and Continue inside scroll content',()=>{
 const h=renderHarness();const C=load('screens/subscreens/WelcomeScreen.tsx',{
 react:h.react,'react-native':{View:'View',Text:'Text',ScrollView:'ScrollView'},'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'},
 '../../components/AnalyticsConsentControl':{default:'Consent'},'../../hooks/useAnalyticsPresentation':{useAnalyticsPresentation:()=>()=>{}},
 '../../contexts/AuthContext':{useAuth:()=>({user:{id:'a'},onboardingComplete:false})},'@react-navigation/native':{useNavigation:()=>({navigate(){}}),useIsFocused:()=>true},
 '../../lib/analytics':{trackEvent(){}},'../../components/FadeInView':{default:'Fade'},'../../components/LimeButton':{default:'Button'},'../../theme':{colors:{dark:'#000'}}}).default;
 h.run=()=>C();h.render();const scroll=nodes(h.value,'ScrollView')[0];assert.equal(nodes(scroll,'Consent').length,1);assert.equal(nodes(scroll,'Consent')[0].props.card,true);assert.ok(nodes(scroll,'Button').some(n=>n.props.label==='Continue'));assert.equal(nodes(h.value,'Button')[0].props.label,'Continue');assert.ok(!scroll.props.contentContainerClassName.includes('justify-between'));
});

test('saved consent without registration stays selected silently and never fires activation callback',async()=>{
 const h=renderHarness();let granted=false,ready=false,activated=0;
 const C=load('components/AnalyticsConsentControl.tsx',{react:h.react,'react-native':{View:'View',Text:'Text',Pressable:'Pressable',Switch:'Switch'},
 '@react-navigation/native':{useNavigation:()=>({navigate(){}})},'../theme':{colors:{lime:'lime'}},
 '../lib/analytics':{getAnalyticsConsentStatus:async()=>({granted,ready,enabled:true}),setAnalyticsConsent:async(_owner,value)=>{granted=value==='granted';}}}).default;
 h.run=()=>C({owner:'a',onGranted:()=>activated++});h.render();await h.flush();
 nodes(h.value,'Switch')[0].props.onValueChange(true);await h.flush();
 assert.equal(nodes(h.value,'Switch')[0].props.value,true);assert.equal(activated,0);
 assert.equal(nodes(h.value,'Text').filter(n=>n.props.accessibilityRole==='alert').length,0);
 nodes(h.value,'Switch')[0].props.onValueChange(false);await h.flush();assert.equal(nodes(h.value,'Switch')[0].props.value,false);
 ready=true;nodes(h.value,'Switch')[0].props.onValueChange(true);await h.flush();assert.equal(activated,1);
});

test('fresh profile ignores an old completed draft, unfinished selections survive interruption',async()=>{
 const h=renderHarness();
 let raw=JSON.stringify({goals:['old'],custody:'daily',ages:['toddler_0_4']});
 const profile={goals:[],custody_pattern:null,kids_ages:[],onboarding_complete:false,updated_at:'new'};
 const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:profile})};
 const hook=load('hooks/useOnboardingProgress.ts',{react:h.react,...restoreLifecycleMocks(),
   '../lib/supabase':{supabase:{from:()=>q}},'../lib/accountPrivacyCleanup':{
   readOwnerSecret:async()=>raw,writeOwnerSecret:async(_id,_key,value)=>{raw=value;},
 }}).default;
 let owner='a';h.run=()=>hook(owner);h.render();await h.flush();
 assert.deepEqual(structuredClone(h.value.choices),{goals:[],custody:null,ages:[]});
 h.value.change({goals:['chosen'],custody:'split',ages:['teen_12_plus']});await h.flush();
 async function reopen(){owner=undefined;h.render();owner='a';h.render();await h.flush();}
 await reopen();
 assert.deepEqual(structuredClone(h.value.choices),{goals:['chosen'],custody:'split',ages:['teen_12_plus']});
 profile.updated_at='reset';
 await reopen();assert.equal(h.value.choices.custody,null);assert.equal(h.value.choices.goals.length,0);
 profile.onboarding_complete=true;profile.updated_at='new';
 await reopen();assert.equal(h.value.choices.goals.length,0);
});

test('Focus replaces selection and both back actions preserve the same family answers',async()=>{
 const h=renderHarness(),history=['Welcome','OnboardingGoals'];
 const navigation={navigate:name=>history.push(name),goBack:()=>history.pop()};
 const choices={goals:[],custody:null,ages:[]};
 const progress={pendingSaveOwner:{current:null},ready:true,choices,error:'',change:patch=>Object.assign(choices,patch)};
 const mocks={react:h.react,'@expo/vector-icons':{Feather:'Feather'},
  'react-native':{View:'View',Text:'Text',Pressable:'Pressable',ScrollView:'ScrollView'},
  'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'},
  '@react-navigation/native':{useNavigation:()=>navigation},
  '../../components/Card':{default:'Card'},'../../components/FadeInView':{default:'FadeInView'},
  '../../components/ui/MessageModal':{default:'MessageModal'},'../../components/ui/StackHeader':{default:'Header'},'../../components/ui/PillButton':{default:'PillButton'},'../../components/LimeButton':{default:'Button'},
  '../../contexts/AuthContext':{useAuth:()=>({user:{id:'a'}})},'../../lib/onboarding':onboarding,
  '../../lib/supabase':{supabase:{}},'../../theme':{colors:{dark:'#000',lime:'lime',text:'white'}}};
 const Focus=load('screens/subscreens/OnboardingGoalsScreen.tsx',mocks).default;
 let retries=0;
 const failed=Focus({navigation,progress:{...progress,ready:false,error:'Restore failed',retry:()=>retries++}});
 const retry=nodes(failed,'Button').find(button=>button.props.label==='Retry');
 assert.ok(retry);retry.props.onPress();assert.equal(retries,1);
 assert.ok(nodes(failed,'PillButton').some(button=>button.props.label==='Back'));
 assert.deepEqual(history,['Welcome','OnboardingGoals']);
 const Family=load('screens/subscreens/OnboardingCustodyScreen.tsx',mocks).default;
 const focus=()=>Focus({progress,onBack:navigation.goBack,onContinue:()=>navigation.navigate('OnboardingCustody')});
  const back=tree=>{
    assert.equal(nodes(tree,'Header').length,0,
      'Onboarding must not render a header chevron');

    const buttons=nodes(tree,'PillButton');
    const control=buttons.find(n=>n.props.label==='Back');

    assert.ok(control,'Back button must exist');
    assert.equal(control.props.variant,'secondary');

    const scroll=nodes(tree,'ScrollView')[0];
    assert.ok(scroll);
    assert.equal(buttons.length,1);
    assert.equal(nodes(scroll,'PillButton')[0],control,
      'Back must scroll with the selection controls');

    const footer=nodes(scroll,'View').find(n=>
      n.children.some(c=>c?.type==='Button') &&
      n.children.some(c=>c===control)
    );

    assert.ok(footer,'Back and Continue must share the footer');

    const primaryIndex=footer.children.findIndex(c=>c?.type==='Button');
    const backIndex=footer.children.indexOf(control);

    assert.ok(primaryIndex >= 0 && backIndex >= 0);
    assert.equal(backIndex,primaryIndex+1,
      'Back must appear directly below Continue');

    return control.props;
  };
 const family=()=>{h.index=0;return Family({progress,onBack:navigation.goBack});};
 const button=tree=>nodes(tree,'Button')[0].props;
 const radios=tree=>nodes(tree,'Pressable').filter(n=>n.props.accessibilityRole==='radio');
 assert.equal(button(focus()).disabled,true);
 back(focus()).onPress();assert.deepEqual(history,['Welcome']);
 history.push('OnboardingGoals');
 radios(focus())[0].props.onPress();radios(focus())[1].props.onPress();
 assert.deepEqual(Array.from(choices.goals),[onboarding.GOALS[1].title]);
 assert.equal(radios(focus()).filter(n=>n.props.accessibilityState.checked).length,1);
 button(focus()).onPress();assert.equal(history.at(-1),'OnboardingCustody');
 assert.equal(button(family()).disabled,true);
 radios(family())[2].props.onPress();radios(family())[1].props.onPress();
 assert.equal(choices.custody,'daily');assert.equal(button(family()).disabled,true);
 for(const i of [0,1])nodes(family(),'Pressable').filter(n=>n.props.accessibilityRole==='checkbox')[i].props.onPress();
 assert.equal(button(family()).disabled,false);
 back(family()).onPress();assert.equal(history.at(-1),'OnboardingGoals');
 radios(focus())[2].props.onPress();button(focus()).onPress();
 assert.equal(radios(family())[1].props.accessibilityState.checked,true);
 assert.equal(choices.ages.length,2);assert.equal(button(family()).disabled,false);
 assert.deepEqual(history,['Welcome','OnboardingGoals','OnboardingCustody']);
});

test('superseded restore cannot overwrite an edit after reconnect',async()=>{
 const h=renderHarness(), lifecycle=restoreLifecycleMocks(), reads=[];
 const q={select:()=>q,eq:()=>q,maybeSingle:()=>new Promise(resolve=>reads.push(resolve))};
 const hook=load('hooks/useOnboardingProgress.ts',{react:h.react,...lifecycle,
   '../lib/supabase':{supabase:{from:()=>q}},'../lib/accountPrivacyCleanup':{
   readOwnerSecret:async()=>null,writeOwnerSecret:async()=>{},
 }}).default;
 h.run=()=>hook('a');h.render();
 lifecycle.apps.forEach(fn=>fn('active'));await h.flush();
 reads[1]({data:null});await h.flush();
 h.value.change({goals:['new']});await h.flush();
 reads[0]({data:{goals:['old']}});await h.flush();
 assert.deepEqual(Array.from(h.value.choices.goals),['new']);
});

test('completion cleanup waits for pending writes and only clears this owner setup',async()=>{
 const keys=new Map([['dadhealth.setup.b','other'],['other.a','keep']]);
 let release;
 const api=load('lib/accountPrivacyCleanup.ts',{
  '@react-native-async-storage/async-storage':{default:{getItem:async()=>null,setItem:async()=>{}}},
  'expo-secure-store':{getItemAsync:async()=>null,deleteItemAsync:async k=>keys.delete(k),
    setItemAsync:async(k,v)=>{await new Promise(r=>release=r);keys.set(k,v);}},
  './offlineSync':{},'./biometric':{},'./analytics':{},
 });
 const write=api.writeOwnerSecret('a','dadhealth.setup.a','last');
 const clear=api.clearOnboardingDraft('a');
 await new Promise(r=>setImmediate(r));release();await Promise.all([write,clear]);
 assert.deepEqual([...keys],[['dadhealth.setup.b','other'],['other.a','keep']]);
});
