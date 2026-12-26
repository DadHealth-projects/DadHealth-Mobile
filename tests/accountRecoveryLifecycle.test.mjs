import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

const flush=()=>new Promise(resolve=>setImmediate(resolve));
function harness(path) {
  const h={storage:new Map(),user:{id:'a',email:'a@example.invalid'},calls:0,effects:[],slots:[],writes:0};
  let index;
  const react={
    createElement:(type,props,...children)=>({type,props:{...props,children}}),
    useState(initial){
      const i=index++;
      if(!(i in h.slots)) h.slots[i]=initial;
      return [h.slots[i],value=>{h.writes++;h.slots[i]=typeof value==='function'?value(h.slots[i]):value;}];
    },
    useRef(initial){return h.slots[index++]??={current:initial};},
    useCallback(fn,deps){
      const i=index++,old=h.slots[i];
      if(!old||deps.some((v,j)=>!Object.is(v,old.deps[j])))h.slots[i]={fn,deps};
      return h.slots[i].fn;
    },
    useEffect(fn,deps){
      const i=index++,old=h.slots[i];
      if(!old||deps.some((v,j)=>!Object.is(v,old.deps[j]))) h.effects.push(()=>{
        old?.cleanup?.();h.slots[i]={deps,cleanup:fn()};
      });
    },
  };
  const bio={
    isBiometricAvailable:async()=>{if(h.failed)throw Error('hardware');return true;},
    hasBiometricCredentials:async id=>{h.checked=id;return false;},getBiometricLabel:async()=>'Face ID',
  };
  const auth={useAuth:()=>({user:h.user,loading:h.loading,resetPassword:()=>{h.calls++;return new Promise((resolve,reject)=>Object.assign(h,{resolve,reject}));}})};
  const modules={
    'expo-secure-store':{getItemAsync:async key=>key==='receipt'?JSON.stringify(h.receipt):h.storage.get(key),setItemAsync:async(k,v)=>h.storage.set(k,v)},
    '../../lib/accountPrivacy':{
      PRIVACY_RECOVERY_KEY:'receipt',subscribePrivacyRecovery:()=>()=>{},privacyAcknowledgmentKey:()=> 'ack',
      privacyRequest:async()=>{h.calls++;return h.pending??{id:'op',state:'completed',cleanupCompleted:true};},
      parsePrivacyStatus:value=>value,privacyStatusMessage:()=>null,
    },
    '../../lib/accountPrivacyCleanup':{clearPrivacyOwnerData:async id=>{h.cleared=id;}},
    '../../lib/supabase':{supabase:{auth:{getSession:async()=>({data:{session:null}})}}},
    react:{...react,default:react,__esModule:true},
    'react-native':{Alert:{alert:(_,__,buttons)=>{h.confirm=buttons[1].onPress;}},AppState:{currentState:'active',addEventListener:()=>({remove(){}})}},
    '@react-navigation/native':{useNavigation:()=>({})},
    '../../contexts/AuthContext':auth,'../../lib/biometric':bio,'../../theme':{colors:{}},
  };
  const exports={};
  const code=ts.transpile(readFileSync(path,'utf8'),{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React},path);
  vm.runInNewContext(code,{exports,require:n=>modules[n]??{__esModule:true,default:n},AbortController,setInterval(){},clearInterval(){}});
  h.render=()=>{
    index=0;
    const tree=(exports.AccountPrivacyRecovery??exports.default)();
    h.effects.splice(0).forEach(fn=>fn());
    return tree;
  };
  h.unmount=()=>h.slots.forEach(slot=>slot?.cleanup?.());
  h.modules=modules;
  return h;
}
function find(tree,title) {
  if(!tree?.props)return;
  if(tree.props.title===title||tree.props.accessibilityLabel===title)return tree.props;
  return tree.props.children.map(child=>find(child,title)).find(Boolean);
}
const settings='screens/subscreens/PrivacySecurityScreen.tsx';
test('biometric failure leaves password reset available and retries only biometrics',async()=>{
  const h=harness(settings);
  h.failed=true;h.render();await flush();
  const tree=h.render();
  assert.ok(find(tree,'Reset password'));
  h.failed=false;
  find(tree,'Retry biometrics').onPress();await flush();
  assert.equal(h.checked,'a');
  assert.equal(find(h.render(),'Retry biometrics'),undefined);
});
test('reset guards double confirmation, account changes, rejection and unmount',async()=>{
  const h=harness(settings);h.render();await flush();
  find(h.render(),'Reset password').onPress();
  h.confirm();h.confirm();
  assert.equal(h.calls,1);
  h.user={id:'b',email:'b@example.invalid'};h.render();await flush();
  const before=h.writes;h.resolve({error:null});await flush();assert.equal(h.writes,before);
  find(h.render(),'Reset password').onPress();h.confirm();h.reject(Error('network'));await flush();
  assert.equal(find(h.render(),'Reset password').disabled,false);
  h.confirm();h.unmount();const last=h.writes;h.resolve({error:null});await flush();assert.equal(h.writes,last);
});
function deletion() {
  const h=harness('components/settings/AccountPrivacySheet.tsx');
  h.receipt={id:'op',owner:'a',kind:'delete',recovery:'a'.repeat(43)};
  return h;
}
test('cold auth restore, unrelated account and logout suppress historical deletion without losing receipt',async()=>{
  const h=deletion();
  h.user=null;h.loading=true;h.render();await flush();
  h.user={id:'b'};h.loading=false;h.render();await flush();
  h.user=null;h.render();await flush();
  assert.equal(h.render().props.visible,false);assert.equal(h.calls,0);
  h.user={id:'a'};h.render();await flush();assert.equal(h.render().props.visible,true);
  h.user=null;h.render();await flush();assert.equal(h.render().props.visible,true);
});
test('switched account ignores late deletion response and signed-out cold recovery works',async()=>{
  const h=deletion();
  let resolve;h.pending=new Promise(r=>{resolve=r;});
  h.render();await flush();assert.equal(h.calls,1);
  h.user={id:'b'};h.render();resolve({id:'op',state:'completed',cleanupCompleted:true});await flush();
  assert.equal(h.render().props.visible,false);assert.equal(h.cleared,undefined);
  const cold=deletion();cold.user=null;cold.render();await flush();assert.equal(cold.render().props.visible,true);
});
test('unrelated logout followed by cold signed-out restart keeps historical receipt private',async()=>{
  const h=deletion();
  h.user={id:'b'};h.render();await flush();
  h.user=null;h.render();await flush();h.unmount();
  const cold=deletion();cold.storage=h.storage;cold.user=null;
  cold.render();await flush();
  assert.equal(cold.render().props.visible,false);
  assert.equal(cold.calls,0);
  assert.equal(cold.cleared,undefined);
  cold.user={id:'a'};cold.render();await flush();
  assert.equal(cold.render().props.visible,true);
});

test('a blocked historical receipt cannot hide a new deletion on the same device',async()=>{
  const first=deletion();
  first.user={id:'b'};
  first.render();
  await flush();
  first.unmount();

  const cold=deletion();
  cold.user=null;
  cold.storage=first.storage;
  cold.receipt={...cold.receipt,id:'op2',owner:'b'};
  cold.pending=Promise.resolve({
    id:'op2',
    state:'completed',
    cleanupCompleted:true
  });

  cold.render();
  await flush();

  assert.equal(cold.calls,1);
  assert.equal(cold.render().props.visible,true);
});
