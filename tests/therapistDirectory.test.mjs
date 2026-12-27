import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import vm from 'node:vm';
test('directory preserves listing details without offering a false booking route',()=>{
  assert.doesNotMatch(screen,/\/pricing|onBook|Linking\.openURL/);
  assert.ok(!screen.includes('Online booking is currently unavailable'));
  assert.ok(screen.includes('>Book</Text>'));
  assert.match(screen, /<Pressable\s+disabled\s+accessibilityRole="button"\s+accessibilityState=\{\{ disabled: true \}\}/);
  for(const field of ['name','spec','availability','price_per_hour']) assert.ok(screen.includes('therapist.'+field));
});
const source = readFileSync('hooks/useTherapists.ts','utf8');
const screen = readFileSync('screens/subscreens/TherapistDirectoryScreen.tsx','utf8');

function directory(mode='listings') {
  const state = [], requests = [], exports = {}, effects = [], checks = [];
  let index, owner, offline, pending, change, appState, tick;
  let focused=true, access={data:true};
  const changed = (i,deps) => !state[i] || deps.some((value,j)=>state[i].deps[j]!==value);
  const react = {
    useState(initial) {
      const i = index++;
      if (!(i in state)) state[i] = initial;
      return [state[i], value => { state[i] = typeof value === 'function' ? value(state[i]) : value; }];
    },
    useRef(initial) { return state[index++] ??= {current:initial}; },
    useCallback(fn,deps) {
      const i=index++;
      if(changed(i,deps)) state[i]={deps,fn};
      return state[i].fn;
    },
    useEffect(fn,deps) {
      const i=index++;
      if(changed(i,deps)) pending.push(()=>{
        effects[i]?.();
        state[i]={deps};
        effects[i]=fn();
      });
    },
  };
  const query = {
    rpc(name) {
      assert.equal(name,'can_access_therapist_directory');
      return {abortSignal:signal=>{ checks.push(signal); return Promise.resolve(access); }};
    },
    channel:()=>query,
    on(type,filter,callback){
      assert.equal(type,'postgres_changes');
      assert.equal(filter.table,'therapist_directory_settings');
      change=callback;return query;
    },
    subscribe:()=>query, removeChannel:()=>{change=null;},
    from:()=>query, select:()=>query, order:()=>query,
    abortSignal:signal=>new Promise((resolve,reject)=>requests.push({resolve,reject,signal})),
  };
  const code = ts.transpile(source,{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS});
  vm.runInNewContext(code,{exports,AbortController,setTimeout,clearTimeout,
    setInterval:fn=>{tick=fn;return 1;},clearInterval:()=>{tick=null;},
    require:name=>name==='react'?react:{
      AppState:{currentState:'active',addEventListener:(_,fn)=>{appState=fn;return {remove(){}};}},
      useIsFocused:()=>focused,useRoute:()=>({key:'directory'}),
      supabase:query,useNetworkStatus:()=>({isOffline:offline})}});
  function render() {
    index=0; pending=[];
    const result=exports.useTherapists(owner,mode);
    pending.forEach(fn=>fn());
    return result;
  }
  return {requests,checks,render,unmount:()=>effects.forEach(cleanup=>cleanup?.()),
    permission:result=>{access=result;}, change:()=>change(), tick:()=>tick(),
    foreground:state=>{appState(state);return render();},
    focus:value=>{focused=value;return render();},
    switchTo(id,isOffline=false) {
      owner=id; offline=isOffline;
      return render();
    }};
}
const flush = () => new Promise(resolve=>setImmediate(resolve));

test('confirmed empty directory followed by failure needs blocking recovery until retry succeeds',async()=>{
  const h=directory();
  h.switchTo('a');
  await flush();
  h.requests[0].resolve({data:[]});
  await flush();
  assert.equal(h.render().hasData,true);
  assert.equal(h.render().therapists.length,0);
  const pending=h.render().refresh();
  await flush();
  h.requests[1].reject(Error('unreachable'));
  await pending;
  assert.equal(h.render().hasData,false);
  assert.match(h.render().error,/load the directory/);
  const retry=h.render().refresh();
  await flush();
  h.requests[2].resolve({data:[{name:'Recovered'}]});
  await retry;
  assert.equal(h.render().therapists[0].name,'Recovered');
  assert.equal(h.render().error,null);
});

test('offline start, reconnect, real failures, single retry and confirmed empty',async()=>{
  const h=directory();
  h.switchTo('a',true);
  assert.equal(h.requests.length,0);
  assert.equal(h.render().hasData,false);
  h.switchTo('a');
  await flush();
  assert.equal(h.render().loading,true);
  h.requests[0].reject(Error('offline'));
  await flush();
  assert.ok(h.render().error);
  const retry=h.render().refresh();
  await flush();
  await h.render().refresh();
  assert.equal(h.requests.length,2);
  assert.equal(h.render().error,null);
  h.requests[1].resolve({data:null,error:{}});
  await retry;
  assert.ok(h.render().error);
  assert.equal(h.render().hasData,false);
  const success=h.render().refresh();
  await flush();
  h.requests[2].resolve({data:[]});
  await success;
  assert.equal(h.render().hasData,true);
  assert.equal(h.render().therapists.length,0);
  assert.equal(h.render().error,null);
});

test('refresh preserves rows, old owners and unmounted requests cannot restore them',async()=>{
  const h=directory();
  h.switchTo('a');
  await flush();
  const rows=[{name:'Fixture',price_per_hour:0}];
  h.requests[0].resolve({data:rows});
  await flush();
  void h.render().refresh();
  assert.equal(h.render().therapists,rows);
  await flush();
  h.requests[1].resolve({data:null});
  await flush();
  assert.equal(h.render().therapists,rows);
  assert.ok(h.render().error);
  const pending=h.render().refresh();
  await flush();
  assert.equal(h.switchTo('b').hasData,false);
  assert.ok(h.requests[2].signal.aborted);
  h.requests[2].resolve({data:rows});
  await pending;
  assert.equal(h.render().hasData,false);
  assert.equal(h.render().loading,true);
  await flush();
  h.unmount();
  assert.ok(h.requests[3].signal.aborted);
  h.requests[3].resolve({data:rows});
  await flush();
  assert.equal(h.render().hasData,false);
});

test('paywalls check only current access, without reading listings or trusting another owner',async()=>{
  const h=directory('access');
  h.switchTo(undefined); await flush();
  assert.equal(h.checks.length,0);
  h.switchTo('a'); await flush();
  assert.equal(h.render().allowed,true);
  h.permission({data:false});
  assert.equal(h.switchTo('b').allowed,undefined);
  await flush();
  assert.equal(h.render().allowed,false);
  h.permission({data:true}); h.change(); await flush();
  assert.equal(h.render().allowed,true);
  assert.equal(h.requests.length,0);
  h.unmount();
});

test('direct entry fails closed on denied, missing or failed access and retries only on fresh permission',async()=>{
  const h=directory();
  h.permission({data:false}); h.switchTo('a'); await flush();
  assert.equal(h.render().allowed,false);
  for(const result of [{data:null},{error:{},data:true}]) {
    h.permission(result);
    await h.render().refresh();
    assert.equal(h.render().allowed,undefined);
    assert.ok(h.render().error);
    assert.equal(h.render().hasData,false);
  }
  assert.equal(h.requests.length,0);
  h.permission({data:true});
  const retry=h.render().refresh(); await flush();
  h.requests[0].resolve({data:[{name:'Fixture'}]}); await retry;
  assert.equal(h.render().hasData,true);
  h.permission({data:false}); h.tick(); await flush();
  assert.equal(h.render().allowed,false);
  assert.equal(h.render().therapists.length,0);
  assert.equal(h.requests.length,1);
  h.unmount();
});

test('setting changes invalidate visible listings and late reads, including after re-grant',async()=>{
  const h=directory();
  h.switchTo('a'); await flush();
  h.requests[0].resolve({data:[{name:'Old'}]}); await flush();
  assert.equal(h.render().therapists.length,1);
  const pending=h.render().refresh(); await flush();
  h.permission({data:false}); h.change();
  assert.equal(h.render().hasData,false);
  assert.equal(h.requests[1].signal.aborted,true);
  h.requests[1].resolve({data:[{name:'Stale'}]}); await pending;
  assert.equal(h.render().allowed,false);
  h.permission({data:true}); h.change(); await flush();
  assert.equal(h.render().therapists.length,0);
  h.requests[2].resolve({data:[{name:'Fresh'}]}); await flush();
  assert.equal(h.render().therapists[0].name,'Fresh');
  h.permission({data:null}); h.change(); await flush();
  assert.equal(h.render().hasData,false);
  assert.ok(h.render().error);
  h.unmount();
});

test('background, blur, offline and logout hide rows until access is reverified',async()=>{
  const h=directory();
  h.switchTo('a');
  for(const [hide,show] of [
    [()=>h.foreground('background'),()=>h.foreground('active')],
    [()=>h.focus(false),()=>h.focus(true)],
    [()=>h.switchTo('a',true),()=>h.switchTo('a')],
    [()=>h.switchTo(undefined),()=>h.switchTo('b')],
  ]) {
    await flush();
    h.requests.at(-1).resolve({data:[{name:'Fixture'}]}); await flush();
    assert.equal(h.render().hasData,true);
    assert.equal(hide().hasData,false);
    assert.equal(show().hasData,false);
  }
  h.unmount();
});

test('blocking recovery occupies available safe area with Back and a single real retry',()=>{
  assert.match(screen,/flexGrow: 1/);
  assert.match(screen,/blocked \? \(\s*<View style=\{\{ flex: 1, justifyContent: 'center', alignItems: 'center'/);
  assert.match(screen,/navigation.goBack\(\)/);
  assert.equal(screen.match(/label="Retry"/g)?.length,1);
  assert.match(screen,/label="Retry" onPress=\{directory.refresh\}/);
  assert.match(screen,/therapist.price_per_hour != null/);
});
