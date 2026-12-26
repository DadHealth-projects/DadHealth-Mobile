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

function directory() {
  const state = [], requests = [], exports = {};
  let index, owner, offline, cleanup, effect;
  const react = {
    useState(initial) {
      const i = index++;
      if (!(i in state)) state[i] = initial;
      return [state[i], value => { state[i] = typeof value === 'function' ? value(state[i]) : value; }];
    },
    useRef(initial) { return state[index++] ??= {current:initial}; },
    useCallback: fn => fn,
    useEffect: fn => { effect = fn; },
  };
  const query = {
    from:()=>query, select:()=>query, order:()=>query,
    abortSignal:signal=>new Promise((resolve,reject)=>requests.push({resolve,reject,signal})),
  };
  const code = ts.transpile(source,{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS});
  vm.runInNewContext(code,{exports,AbortController,setTimeout,clearTimeout,
    require:name=>name==='react'?react:{supabase:query,useNetworkStatus:()=>({isOffline:offline})}});
  function render() { index=0; return exports.useTherapists(owner); }
  return {requests,render,unmount:()=>cleanup(),switchTo(id,isOffline=false) {
    cleanup?.();
    owner=id; offline=isOffline;
    const before=render();
    cleanup=effect();
    return before;
  }};
}
const flush = () => new Promise(resolve=>setImmediate(resolve));

test('confirmed empty directory followed by failure needs blocking recovery until retry succeeds',async()=>{
  const h=directory();
  h.switchTo('a');
  h.requests[0].resolve({data:[]});
  await flush();
  assert.equal(h.render().hasData,true);
  assert.equal(h.render().therapists.length,0);
  const pending=h.render().refresh();
  h.requests[1].reject(Error('unreachable'));
  await pending;
  assert.equal(h.render().hasData,false);
  assert.match(h.render().error,/load the directory/);
  const retry=h.render().refresh();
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
  assert.equal(h.render().loading,true);
  h.requests[0].reject(Error('offline'));
  await flush();
  assert.ok(h.render().error);
  const retry=h.render().refresh();
  await h.render().refresh();
  assert.equal(h.requests.length,2);
  assert.equal(h.render().error,null);
  h.requests[1].resolve({data:null,error:{}});
  await retry;
  assert.ok(h.render().error);
  assert.equal(h.render().hasData,false);
  const success=h.render().refresh();
  h.requests[2].resolve({data:[]});
  await success;
  assert.equal(h.render().hasData,true);
  assert.equal(h.render().therapists.length,0);
  assert.equal(h.render().error,null);
});

test('refresh preserves rows, old owners and unmounted requests cannot restore them',async()=>{
  const h=directory();
  h.switchTo('a');
  const rows=[{name:'Fixture',price_per_hour:0}];
  h.requests[0].resolve({data:rows});
  await flush();
  h.switchTo('a',true);
  assert.equal(h.render().therapists,rows);
  h.switchTo('a');
  h.requests[1].resolve({data:null});
  await flush();
  assert.equal(h.render().therapists,rows);
  assert.ok(h.render().error);
  const pending=h.render().refresh();
  assert.equal(h.switchTo('b').hasData,false);
  assert.ok(h.requests[2].signal.aborted);
  h.requests[2].resolve({data:rows});
  await pending;
  assert.equal(h.render().hasData,false);
  assert.equal(h.render().loading,true);
  h.unmount();
  assert.ok(h.requests[3].signal.aborted);
  h.requests[3].resolve({data:rows});
  await flush();
  assert.equal(h.render().hasData,false);
});

test('blocking recovery occupies available safe area with Back and a single real retry',()=>{
  assert.match(screen,/flexGrow: 1/);
  assert.match(screen,/blocked \? \(\s*<View style=\{\{ flex: 1, justifyContent: 'center', alignItems: 'center'/);
  assert.match(screen,/navigation.goBack\(\)/);
  assert.equal(screen.match(/label="Retry"/g)?.length,1);
  assert.match(screen,/label="Retry" onPress=\{directory.refresh\}/);
  assert.match(screen,/therapist.price_per_hour != null/);
});
