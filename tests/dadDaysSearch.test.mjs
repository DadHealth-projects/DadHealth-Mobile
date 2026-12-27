import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import vm from 'node:vm';
function setup({status=200,body={results:[]},owner='a',network=false,invalidJson=false,setupFailure=false}={}) {
 const exports={},logs=[],requests=[];
 vm.runInNewContext(ts.transpileModule(readFileSync('lib/dadDaysRequest.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{
 exports,__DEV__:true,AbortController,setTimeout,clearTimeout,console:{log:(_tag,data)=>logs.push(data)},
 require:n=>n==='expo-crypto'?{randomUUID:()=> {if(setupFailure) throw Error('PRIVATE native failure');return 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';}}:{supabase:{auth:{getSession:async()=>({data:{session:owner?{user:{id:owner},access_token:'current-token'}:null}})}}},
 fetch:async(url,init)=>{requests.push(init);if(network)throw Error('PRIVATE');return {status,ok:status<400,headers:new Headers(),json:async()=>{if(invalidJson)throw Error('PRIVATE');return body;}}}
 });return {run:payload=>exports.dadDaysRequest('https://example.invalid','a',payload),logs,requests};
}
test('uses current session, accepts empty success and does not log successful searches',async()=>{const h=setup();assert.equal((await h.run({budget:'free'})).results.length,0);assert.equal(h.requests[0].headers.Authorization,'Bearer current-token');assert.equal(h.logs.length,0);});
test('owner mismatch and expired session cannot search; HTML 401 remains session failure',async()=>{for(const opts of [{owner:'b'},{owner:null},{status:401,invalidJson:true}]){const h=setup(opts);await assert.rejects(h.run({}),e=>e.code==='session_expired');if(opts.owner!==undefined)assert.equal(h.requests.length,0);}});
test('validation, limit, rate, provider, malformed success and network remain distinct',async()=>{for(const [opts,code] of [[{status:400,body:{error:'invalid_request'}},'invalid_request'],[{status:403,body:{error:'search_limit_reached'}},'search_limit_reached'],[{status:503,body:{error:'search_limit_reached'}},'server_failed'],[{status:429,body:{}},'rate_limit_exceeded'],[{status:503,body:{error:'provider_failed'}},'provider_failed'],[{body:{}},'response_invalid'],[{invalidJson:true},'response_invalid'],[{network:true},'network_failed']]){const h=setup(opts);await assert.rejects(h.run({}),e=>e.code===code);assert.ok(!JSON.stringify(h.logs).includes('PRIVATE'));}});
const screen=readFileSync('screens/subscreens/DadDaysSearchScreen.tsx','utf8');
const marker='const search = useCallback(async () => {';
assert.ok(screen.includes(marker));
const start=screen.indexOf(marker)+marker.length;
const end=screen.indexOf('\n  }, [budget',start);
assert.ok(end > start);
function searchHarness() {
 const h={results:['previous'],error:null,empty:false,owner:'a',calls:0,paywalls:0};const refs={searchLock:{current:false},searchGeneration:{current:0},ageOwner:{current:'a'}};
 const context={__DEV__:true,console:{log(){}},...refs,locationLock:{current:false},user:{id:'a'},session:{access_token:'old'},isOffline:false,childAge:'primary',coords:{latitude:1,longitude:1},WEB_URL:'fixture',postcode:'',budget:'free',radius:'20',quickFilters:[],searchesUsed:0,isPro:true,dadDaysAccess:true,navigation:{navigate:(...args)=>h.route=args},Keyboard:{dismiss(){}},revealResults:{current:false},resultsOwner:{current:'a'},setResultsVersion(){},trackEvent(){},setSearchesUsed(){},setSearching(){},setLocationError:m=>h.error=m,setSearchError:m=>h.error=m,setEmptySearch:v=>h.empty=v,setResults:v=>h.results=v,dadDaysRequest:()=>{h.calls++;return new Promise((resolve,reject)=>{h.resolve=resolve;h.reject=reject;});},DadDaysRequestError:class extends Error{},exports:{}};
 vm.runInNewContext(ts.transpileModule('exports.run=async()=>{'+screen.slice(start,end)+'}',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText,context);
 return {...h,get state(){return h;},refs,context,run:context.exports.run};
}
test('failed retry preserves results; duplicate tap is ignored; successful retry replaces results and empty is not error',async()=>{const h=searchHarness();const first=h.run();await h.run();assert.equal(h.state.calls,1);h.state.reject(Error('fixture'));await first;assert.deepEqual(h.state.results,['previous']);const retry=h.run();h.state.resolve({results:[]});await retry;assert.equal(h.state.results.length,0);assert.equal(h.state.error,null);assert.equal(h.state.empty,true);assert.equal(h.state.paywalls,0);});
test('missing age never sends; account switch discards late results',async()=>{const h=searchHarness();h.context.childAge=null;await h.run();assert.equal(h.state.calls,0);assert.match(h.state.error.inline,/Choose a child age/);h.context.childAge='primary';const p=h.run();h.refs.ageOwner.current='b';h.state.resolve({results:[{name:'private'}]});await p;assert.deepEqual(h.state.results,['previous']);});

test('native request-ID setup failure is diagnosed before fetch without logging native errors',async()=>{const h=setup({setupFailure:true});await assert.rejects(h.run({}),e=>e.code==='client_setup_failed');assert.equal(h.requests.length,0);assert.equal(h.logs.length,1);assert.deepEqual(Object.keys(h.logs[0]).sort(),['code','requestId','stage','status']);assert.equal(h.logs.at(-1).stage,'setup');assert.equal(h.logs.at(-1).code,'client_setup_failed');assert.ok(!JSON.stringify(h.logs).includes('PRIVATE'));});

test('member can search after three searches and confirmed denial routes to membership', async()=>{
  const h=searchHarness(); h.context.searchesUsed=3;
  const pending=h.run(); assert.equal(h.state.calls,1); h.state.resolve({results:[]}); await pending;
  h.context.dadDaysAccess=false; await h.run();
  assert.equal(h.state.calls,1); assert.equal(h.state.route[0],'ProSubscription');
});

test('server limit remains visible without a promotional prompt', async()=>{
  const h=searchHarness(); const pending=h.run();
  h.state.reject(Object.assign(new h.context.DadDaysRequestError('Search unavailable'), {status:403, code:'search_limit_reached'}));
  await pending;
  assert.equal(h.state.error,'Search unavailable'); assert.equal(h.state.route,undefined);
  assert.equal(h.refs.searchLock.current,false);
});

function callback(name, context) {
  const from = screen.indexOf('const '+name+' = useCallback(');
  const to = screen.indexOf('\n  }, [',from);
  assert.ok(from >= 0 && to > from);
  return vm.runInNewContext(ts.transpile('exports.run='+screen.slice(from,to).split('useCallback(')[1]+'}', {target:ts.ScriptTarget.ES2022}),context);
}

test('verified unlimited, limited zero, missing and malformed allowance stay distinct',async()=>{
  for (const [isPro,searchesUsed,limit,accepted] of [
    [true,null,null,true],[false,0,3,true],[false,null,3,false],[false,-1,3,false],
    [false,1.5,3,false],[true,null,3,false],[null,0,3,false],[true,undefined,null,false],
  ]) {
    const h=searchHarness(), values=[];
    Object.assign(h.context,{accessRequestId:{current:0},activeAccess:{current:null},setAgeLookupFailed(){},ageChosen:{current:false},
      AGES:[{value:'toddler'}],setIsPro(){},setSearchesUsed:v=>values.push(v),setChildAge:v=>values.push(v),
      dadDaysRequest:async()=>({isPro,searchesUsed,limit,childAge:'toddler'})});
    await callback('loadAccess',h.context)();
    assert.deepEqual(values,accepted?[searchesUsed,'toddler']:[]);
  }
});

test('failed postcode replacement cannot send previous coordinates or erase past results',async()=>{
  const h=searchHarness(), c=h.context;
  Object.assign(c,{postcode:'OLD',postcodeInput:'invalid',locating:false,setLocating(){},
    setCoords:v=>c.coords=v,setPostcode:v=>c.postcode=v,withLocationDeadline:p=>p,
    fetch:async()=>({ok:false,status:404,json:async()=>({})})});
  await callback('usePostcode',c)();
  assert.match(h.state.error.inline,/postcode/);
  const pending=h.run();
  assert.equal(h.state.calls,0);
  await pending;
  assert.deepEqual(h.state.results,['previous']);
});
test('GPS denial leaves postcode available and duplicate postcode taps resolve once',async()=>{
  const {context:c,state}=searchHarness();
  Object.assign(c,{locating:false,setLocating(){},setCoords:v=>c.coords=v,setPostcode:v=>c.postcode=v,
    Location:{getForegroundPermissionsAsync:async()=>({status:'denied',canAskAgain:false})},
    Alert:{alert(){}},withLocationDeadline:p=>p,postcodeInput:' ab1 ',setPostcodeInput(){}});
  await callback('useLocation',c)();
  assert.equal(c.coords,null);
  assert.match(state.error,/not allowed/);
  let calls=0;
  c.fetch=async()=>{calls++;return {ok:true,json:async()=>({result:{latitude:10,longitude:20}})}};
  const usePostcode=callback('usePostcode',c);
  await Promise.all([usePostcode(),usePostcode()]);
  assert.equal(calls,1);
  assert.equal(c.coords.latitude,10);
  assert.equal(c.postcode,'AB1');
});

for (const action of ['edit','GPS','Use','keyboard']) {
  test('pending search protects location against '+action+' and repeated taps',async()=>{
    const h=searchHarness(), c=h.context;
    let lookups=0;
    Object.assign(c,{postcodeInput:'OLD',postcode:'OLD',locating:false,searching:false,
      setPostcode:v=>c.postcode=v,setCoords:v=>c.coords=v,setPostcodeInput:v=>c.postcodeInput=v,
      setLocating(){},withLocationDeadline:p=>p,fetch:async()=>{lookups++;return {status:404}},
      Location:{getForegroundPermissionsAsync:async()=>{lookups++;throw Error('unexpected GPS')}}});
    c.usePostcode=callback('usePostcode',c);
    const input=screen.split('<TextInput value={postcodeInput}')[1].split('/>')[0];
    const handler=name=>vm.runInNewContext('('+input.split(name+'={')[1].split('}}')[0]+'})',c);
    const attempt=action==='edit'?()=>handler('onChangeText')('NEW')
      :action==='GPS'?callback('useLocation',c)
      :action==='Use'?c.usePostcode:handler('onSubmitEditing');
    const pending=h.run();
    await attempt();
    await attempt();
    assert.deepEqual(h.state.results,['previous']);
    h.state.resolve({results:[{name:'Original location'}]});
    await pending;
    assert.equal(lookups,0);
    assert.equal(c.postcodeInput,'OLD');
    assert.equal(c.postcode,'OLD');
    assert.equal(c.coords.latitude,1);
    assert.equal(c.childAge,'primary');
    assert.equal(h.state.results[0].name,'Original location');
    assert.equal(h.refs.searchLock.current,false);
  });
}

test('allowance failure offers one retry and a delayed default never replaces manual age',async()=>{
  const {context:c}=searchHarness();
  let calls=0, failed=false, resolve;
  Object.assign(c,{
    ageChosen:{current:false},activeAccess:{current:null},accessRequestId:{current:0},
    AGES:[{value:'toddler'}],setAgeLookupFailed:v=>failed=v,setIsPro(){},setSearchesUsed(){},
    setChildAge:v=>c.childAge=v,childAge:null,
    dadDaysRequest:async()=>{
      if (++calls===1) throw Error('unavailable');
      return new Promise(done=>resolve=done);
    },
  });
  const load=callback('loadAccess',c);
  await load();
  assert.equal(failed,true);
  assert.equal(c.childAge,null);
  const retry=load();
  await load();
  assert.equal(calls,2);
  assert.equal(failed,false);
  c.ageChosen.current=true;
  c.childAge='teen';
  resolve({isPro:true,searchesUsed:null,limit:null,childAge:'toddler'});
  await retry;
  assert.equal(c.childAge,'teen');
});
