import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const compiled = new Map();
function load(file, mocks = {}) {
  if (!compiled.has(file)) {
    const source = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
    const { outputText } = ts.transpileModule(source, { compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React,
    } });
    compiled.set(file, Function('exports', 'require', outputText));
  }
  const exports = {};
  compiled.get(file)(exports, name => {
    if (name in mocks) return mocks[name];
    if (name.startsWith('../../components/')) return { __esModule: true, default: name.split('/').pop() };
    throw Error('Unexpected import ' + name);
  });
  return exports;
}

const activities = load('lib/manualActivities.ts', { './supabase': {}, './analyticsOccurrence': {} });
const units = load('lib/weightUnits.ts');

// Render the real form and drive its controls. The shared native dialog's dismissal
// lifecycle is exercised separately in onboardingWizard.test.mjs.
async function form(name, pillar = 'bond') {
  const h = { focused: true, back: 0, writes: [], refreshes: 0, alerts: [] };
  const state = [], effects = [];
  let index, pending, nodes;
  const react = {
    createElement(type, props, ...children) {
      if (typeof type === 'function') return type({ ...props, children });
      const node = { type, props: props ?? {}, children };
      nodes.push(node);
      return node;
    },
    useState(initial) {
      const i = index++;
      if (!(i in state)) state[i] = initial;
      return [state[i], v => { state[i] = typeof v === 'function' ? v(state[i]) : v; }];
    },
    useRef: v => state[index++] ??= { current: v },
    useMemo: fn => fn(),
    useEffect(fn, deps) {
      const i = index++;
      if (!effects[i] || deps.some((v,j) => v !== effects[i].deps[j])) pending.push(() => {
        effects[i]?.cleanup?.();
        effects[i] = { deps, cleanup: fn() };
      });
    },
  };
  const write = async (...args) => { h.writes.push(args); return h.write ? h.write() : true; };
  const navigation = { goBack: () => h.back++, isFocused: () => h.focused };
  const Screen = load('screens/subscreens/' + name + 'Screen.tsx', {
    react: { ...react, default: react }, '../../theme': { colors: {} },
    'react-native': { TextInput:'Input', Pressable:'Pressable', Platform:{OS:'ios'},
      Alert:{alert:(...args)=>h.alerts.push(args)} },
    '@react-navigation/native': { useIsFocused:()=>h.focused, useNavigation:()=>navigation, useRoute:()=>({params:{pillar}}) },
    'react-native-safe-area-context': {}, '@expo/vector-icons': {}, 'expo-crypto': {randomUUID:()=> 'request'},
    '@react-native-community/datetimepicker': {}, '../../components/FormKeyboard': {},
    '../../contexts/AuthContext': { useAuth:()=>({user:{id:'owner'}}) },
    '../../contexts/NetworkContext': { useNetworkStatus:()=>({isOffline:false}) },
    '../../hooks/useDashboard': { refreshDashboardForUser:async()=>{ h.refreshes++; await h.refresh?.(); } },
    '../../lib/supabase': { supabase:{rpc:async()=>({data:{}}),from:()=>({
      insert:write, select(){return this;}, eq(){return this;}, maybeSingle:async()=>({data:{id:'request'}}),
    })} },
    '../../lib/manualActivities': { ...activities, createManualActivity:write },
    '../../lib/manualSteps': { readDailySteps:async()=>null, saveManualSteps:write, MAX_MANUAL_STEPS:100000 },
    '../../lib/checkInCalendar': { checkInDate:()=> '2026-12-27', parseCheckInCalendar:v=>v },
    '../../lib/weightLogs': { createWeightLog:write, updateWeightLog:write, deleteWeightLog:write,
      weightTimestampForDate:()=> '2026-12-27T12:00:00Z',
      readLatestWeight:async()=>({id:'entry',revision:1,weight_kg:75,source:'manual',logged_at:'2026-12-27'}) },
    '../../lib/weightPreferences': { readWeightUnit:async()=> 'kg' }, '../../lib/weightUnits':units,
    '../../lib/appleHealth':{syncAppleWeightAfterWrite:async()=>h.sync ?? null}, '../../lib/healthConnect':{},
    '../../lib/dashboardFreshness':{markDashboardStale(){}}, '../../lib/healthDataChanges':{notifyHealthDataChanged(){}},
    '../../lib/analytics': {trackEvent(){}}, '../../lib/communityLabels':{communityTagLabel:t=>t}, '../../lib/dashboardIcons':{},
  }).default;
  h.render = () => { index=0; nodes=[]; pending=[]; Screen(); pending.forEach(fn=>fn()); };
  h.settle = async () => { for(let i=0;i<4;i++){ await new Promise(setImmediate); h.render(); } };
  h.find = type => nodes.find(n=>n.type===type)?.props;
  h.dialog = () => nodes.find(n=>n.type==='MessageModal' && n.props.message)?.props;
  h.button = label => {
    const node = nodes.find(n=>n.props.onPress && (n.props.label===label || n.children[0]?.children?.includes(label)));
    assert.ok(node, 'Missing control ' + label);
    assert.ok(!node.props.disabled, 'Disabled control ' + label);
    return node.props.onPress;
  };
  h.unmount = () => effects.forEach(e=>e?.cleanup?.());
  h.render(); await h.settle();
  return h;
}

async function confirm(h, label, title, shouldReturn=true) {
  const save = h.button(label);
  save(); save();
  await h.settle();
  assert.equal(h.writes.length,1);
  assert.equal(h.back,0,'must wait for dismissal');
  assert.equal(h.dialog()?.title,title);
  assert.equal(h.dialog().success,true);
  h.render();
  assert.ok(h.dialog());
  h.dialog().onDismissed();
  h.render();
  assert.equal(h.back,Number(shouldReturn));
  assert.equal(h.dialog(),undefined);
}

test('verified zero steps confirm even when background dashboard refresh fails', async()=>{
  const h=await form('ManualSteps');
  h.find('Input').onChangeText('0'); h.render();
  h.refresh=async()=>{throw Error('refresh');};
  await confirm(h,'Save steps','Steps saved');
  assert.equal(h.writes[0][2],0);
  assert.equal(h.refreshes,1);
});

test('a save finishing behind another screen waits for focus without popping that screen',async()=>{
  const h=await form('ManualSteps');
  h.find('Input').onChangeText('900'); h.render();
  h.button('Save steps')(); h.focused=false;
  await h.settle();
  assert.equal(h.dialog(),undefined);assert.equal(h.back,0);
  h.focused=true;h.render();
  assert.equal(h.dialog()?.title,'Steps saved');
  h.dialog().onDismissed();assert.equal(h.back,1);
});

test('a rejected step correction retains reload and never confirms',async()=>{
  const h=await form('ManualSteps');
  h.find('Input').onChangeText('123'); h.render();
  h.write=()=>false; h.button('Save steps')(); await h.settle();
  assert.equal(h.dialog(),undefined); assert.equal(h.back,0);
  assert.match(h.find('InlineFormError').message,/newer correction/);
  assert.ok(h.button('Reload steps'));
});

for (const pillar of ['bond','body','mind']) test(pillar+' manual log confirms once independently of refresh',async()=>{
  const h=await form('ManualActivityLog',pillar);
  if (pillar!=='bond') h.find('Input').onChangeText('30');
  if (pillar==='body') h.button('moderate')();
  h.refresh=()=>new Promise(()=>{});
  h.render();
  await confirm(h,'Save activity','Activity logged');
  assert.equal(h.writes[0][2].pillar,pillar);
  assert.equal(h.refreshes,1);
});

test('weight create returns on acknowledgement and edit stays on the form',async()=>{
  const add=await form('ManualWeight');
  add.find('Input').onChangeText('77');add.render();
  await confirm(add,'Save weight','Weight saved');
  const edit=await form('ManualWeight');
  edit.button('Edit latest weight')();edit.render();
  edit.find('Input').onChangeText('77');edit.render();
  await confirm(edit,'Save changes','Weight updated',false);
});

test('confirmed deletion retains destructive prompt and pending health sync guidance',async()=>{
  const h=await form('ManualWeight');
  h.sync={pending:true};
  h.button('Delete latest weight')();
  assert.equal(h.writes.length,0);
  h.alerts[0][2].find(b=>b.style==='destructive').onPress();
  await h.settle();
  assert.equal(h.alerts.length,1);
  assert.equal(h.dialog()?.title,'Weight removed');
  assert.match(h.dialog().message,/Sync Now in Health Permissions/);
  assert.equal(h.dialog().success,false);
  h.dialog().onDismissed();assert.equal(h.back,0);
});

test('new post waits for confirmation before leaving the composer',async()=>{
  const h=await form('CreateCommunityPost');
  h.find('MultilineTextInput').onChangeText('Fixture');h.render();
  await confirm(h,'Start a Post','Post published');
});

test('invalid Body duration stays inline and never writes',async()=>{
  const h=await form('ManualActivityLog','body');
  h.button('Save activity')();await h.settle();
  assert.match(h.find('InlineFormError').message.inline,/duration/);
  assert.equal(h.writes.length,0);
  assert.equal(h.dialog(),undefined);
});

test('late Bond save after account form unmount cannot navigate or refresh the old owner',async()=>{
  const h=await form('ManualActivityLog');
  let finish;
  h.write=()=>new Promise(resolve=>{finish=resolve;});
  h.button('Save activity')();h.render();
  assert.equal(h.dialog(),undefined);
  h.unmount();finish();
  await new Promise(setImmediate);
  assert.equal(h.back,0);
  assert.equal(h.refreshes,0);
});

test('a failed weight save keeps retry and never confirms',async()=>{
  const h=await form('ManualWeight');
  h.find('Input').onChangeText('77');h.render();
  h.write=async()=>{throw Error('network');};
  h.button('Save weight')();await h.settle();
  assert.equal(h.back,0);
  assert.equal(h.dialog(),undefined);
  assert.ok(h.button('Retry save'));
  assert.match(h.find('InlineFormError').message,/Could not confirm/);
});

test('lost post response waits for a verified lookup and avoids a duplicate write',async()=>{
  const h=await form('CreateCommunityPost');
  h.find('MultilineTextInput').onChangeText('Fixture');h.render();
  h.write=async()=>({error:{code:'08007'}});
  h.button('Start a Post')();await h.settle();
  assert.equal(h.dialog(),undefined);
  h.button('Check post status')();await h.settle();
  assert.equal(h.dialog()?.title,'Post published');
  assert.equal(h.writes.length,1);
  assert.equal(h.back,0);
  h.dialog().onDismissed();
  assert.equal(h.back,1);
});

test('milestone confirmation requires a saved row and successful optional photo upload',async()=>{
  const source=readFileSync(new URL('../screens/subscreens/MilestoneTrackerScreen.tsx',import.meta.url),'utf8');
  const start=source.indexOf('  const saveMilestone =');
  const end=source.indexOf('  const editMilestone =',start);
  assert.ok(start>=0 && end>start);
  const run=Function('env','with(env){'+ts.transpile(source.slice(start,end),{target:ts.ScriptTarget.ES2022})+'return saveMilestone()}');
  for(const result of ['new','edited','failed','photo failed']){
    let receipt, error;
    const query={ insert:()=>query,update:()=>query,eq:()=>query,select:()=>query,
      single:async()=>result==='failed'?{error:true}:{data:{id:'entry'}} };
    await run({
      useCallback:fn=>fn, note:'Fixture',user:{id:'owner'}, isOffline:false, saving:false,
      date:new Date(),tag:'moment',photo:{},editingId:result==='edited'?'entry':null,
      supabase:{from:()=>query}, setSaving(){}, setNote(){}, setDate(){}, setTag(){}, setPhoto(){}, setEditingId(){},
      setReceipt:v=>receipt=v, setFormError:v=>error=v, saveLock:{current:false},
      trackEvent(){}, markDashboardStale(){}, refresh:async()=>{}, refreshDashboard:async()=>{},
      showOfflineAction(){}, uploadPhoto:async()=>result!=='photo failed',
    });
    if(result==='failed'||result==='photo failed'){
      assert.ok(error);assert.ok(!receipt);
    } else assert.equal(receipt,result==='edited'?'updated':'saved');
  }
  assert.match(source,/<MessageModal success title=\{.Milestone /);
});
