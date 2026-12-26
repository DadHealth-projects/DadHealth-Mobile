import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const compile = (file) => ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const plain = (v) => JSON.parse(JSON.stringify(v));
const DAY = 86_400_000;

function loadCore() {
  const exports = {};
  vm.runInNewContext(compile('lib/healthSyncCore.ts'), { require: loadCalendarDependency, exports, Intl, Date, Math, Number, Map, Object, String, Array, Error });
  return exports;
}

/** Apple Health module with mocked HealthKit and Supabase. All data synthetic. */
function appleHarness({ steps = 'empty', workouts = [], sleep = [], timezone = 'Europe/London', changes = [], calendarError = false, calendarChangesDuringRead = false, secondCalendarError = false } = {}) {
  const core = loadCore();
  let calendarReads = 0;
  const calendar = {};
  vm.runInNewContext(
    compile('lib/checkInCalendar.ts'),
    { exports: calendar, Intl, Date }
  );
  const h = { session: 'user-a', rpc: [], updates: [], deletes: [], gate: null, core };
  const now = Date.now();
  const healthKit = {
    isHealthDataAvailable: () => true,
    AuthorizationRequestStatus: { unnecessary: 2, shouldRequest: 1 },
    getRequestStatusForAuthorization: async () => h.authorization ?? 2,
    requestAuthorization: async (opts) => { h.requested = opts.toRead; h.requestedWrite = opts.toShare; return true; },
    queryStatisticsCollectionForQuantity: async () => {
      if (h.gate) await h.gate;
      if (steps === 'fail') throw new Error('native read failed');
      if (steps === 'empty') return [];
      return steps.map(([offsetMs, value]) => ({ startDate: new Date(now - offsetMs), sumQuantity: { quantity: value } }));
    },
    queryWorkoutSamples: async () => workouts.map(([startOffset, minutes, uuid]) => ({ uuid,
      startDate: new Date(now - startOffset), endDate: new Date(now - startOffset + minutes * 60_000), duration: { quantity: minutes * 60, unit: 's' },
    })),
    queryCategorySamples: async () => sleep,
  };
  const table = (name) => {
    const q = {
      select: () => q, eq: () => q,
      maybeSingle: async () => name === 'user_profile' ? { data: { timezone }, error: null } : { data: { id: 'connection-a' }, error: null },
      update: (v) => { h.updates.push([name, v]); return { eq: () => ({ eq: async () => ({ error: null }) }) }; },
      delete: () => { h.deletes.push(name); return { eq: () => ({ eq: async () => ({ error: null }) }) }; },
      upsert: async () => ({ error: null }),
    };
    return q;
  };
  const supabase = {
    auth: { getSession: async () => ({ data: { session: h.session ? { user: { id: h.session } } : null } }) },
    from: table,
    rpc: async (name, args) => {
      if (name === 'get_scoring_calendar') {
        calendarReads += 1;

        if (calendarReads > 1 && secondCalendarError) {
          return {
            data: null,
            error: new Error('calendar unavailable')
          };
        }

        if (calendarReads > 1 && calendarChangesDuringRead) {
          return {
            data: { timezone: 'Asia/Karachi', changes },
            error: null
          };
        }

        return calendarError
          ? { data: null, error: new Error('calendar unavailable') }
          : { data: { timezone, changes }, error: null };
      }
      if (name === 'sync_imported_workouts') {
        h.rpc.push([name,plain(args)]);
        return { data:0, error:h.workoutError };
      }
      h.rpc.push([name, plain(args)]); if (h.rpcError) return { data: null, error: { message: h.rpcError } }; return { data: { metrics_written: args.p_metrics.length, sleep_written: args.p_sleep.length, synced_at: args.p_complete ? new Date().toISOString() : null }, error: null }; },
  };
  const exports = {};
  vm.runInNewContext(compile('lib/appleHealth.ts'), {
    exports, Intl, Date, Math, Number, Map, Set, Object, String, Array, Error, Promise,
    require: (name) => ({
      'react-native': { Platform: { OS: 'ios' }, TurboModuleRegistry: { get: () => ({}) } },
      './supabase': { supabase },
      './healthTransport': { healthTransport: async (owner) => ({ client: supabase, guard: core.createHealthSyncGuard(owner, async () => h.session) }) },
      './healthDataChanges': { notifyHealthDataChanged() {} },
    './dashboardFreshness': { markDashboardStale: id => { h.stale = id; } },
      './healthSyncCore': core,
      './appleHealthWeight': {
        syncAppleWeights: async () => h.weight ?? ({
          imported: 0,
          exported: 0,
          importFailed: false,
          exportConflict: false,
          writePermission: true,
          pending: false,
        }),
      },
      './importedWorkouts': (() => {
        const exports = {};
        vm.runInNewContext(compile('lib/importedWorkouts.ts'), { exports, Date });
        return exports;
      })(),
      './checkInCalendar': calendar,
      './healthRefreshWindow': { nextRefreshDays: async () => 7, markRefreshCompleted: async (_,owner,days) => { h.completedDays = days; } },
      '@kingstinct/react-native-healthkit': healthKit,
    })[name] ?? assert.fail(`unexpected import ${name}`),
  });
  h.api = exports;
  return h;
}

test('Apple Health distinguishes outstanding permission requests from unknown status without syncing', async () => {
  for (const [status, code] of [[1,'permission_denied'], [0,'unavailable']]) {
    const h = appleHarness();
    h.authorization = status;
    await assert.rejects(h.api.syncAppleHealthIfConnected('user-a', {force:true}),
      error => error.name === 'AppleHealthError' && error.code === code);
    assert.equal(h.requested, undefined);
    assert.equal(h.rpc.length, 0);
    assert.equal(h.updates.length, 0);
  }
});

test('scope: reads steps, recorded workouts, sleep and weight; no resting heart rate or Apple Exercise Time', async () => {
  const h = appleHarness({ workouts: [[2 * DAY, 30]] });
  await h.api.connectAppleHealth('user-a');
  assert.deepEqual(plain(h.requested), ['HKQuantityTypeIdentifierStepCount', 'HKWorkoutTypeIdentifier', 'HKCategoryTypeIdentifierSleepAnalysis', 'HKQuantityTypeIdentifierBodyMass']);
  assert.deepEqual(plain(h.requestedWrite), ['HKQuantityTypeIdentifierBodyMass']);
  const metrics = h.rpc[0][1].p_metrics;
  assert.ok(metrics.every((m) => m.metric_type !== 'resting_hr'));
  const src = read('lib/appleHealth.ts');
  assert.doesNotMatch(src, /RestingHeartRate|AppleExerciseTime|resting_hr/);
  assert.doesNotMatch(read('app.json'), /READ_RESTING_HEART_RATE|resting heart rate/i);
});

test('workouts: actual durations feed active minutes once; days without workouts are genuine zeros', async () => {
  const h = appleHarness({ workouts: [[2 * DAY, 30], [2 * DAY - 10 * 60_000, 30]] });
  const result = await h.api.syncAppleHealth('user-a', 7);
  const active = h.rpc[0][1].p_metrics.filter((m) => m.metric_type === 'active_mins');
  assert.equal(active.length, 7, 'every day in the window is sent so corrections and deletions apply');
  assert.equal(active.reduce((sum, m) => sum + m.value, 0), 40, 'overlapping workouts (30 + 30 overlapping by 20) count 40 minutes, not 60');
  assert.ok(active.some((m) => m.value === 0), 'genuine zero days');
  assert.equal(result.readableData, true);
});

test('reconciliation: a failed read never sends values for that metric; an empty read cannot erase history', async () => {
  const failed = appleHarness({ steps: 'fail', workouts: [[DAY, 20]] });
  await assert.rejects(failed.api.syncAppleHealth('user-a', 7), /health_read_incomplete/);
  assert.equal(failed.rpc[0][1].p_complete, false);
  const metrics = failed.rpc[0][1].p_metrics;
  assert.ok(metrics.every((m) => m.metric_type !== 'steps'), 'failed step read sends no step rows');
  assert.ok(metrics.some((m) => m.metric_type === 'active_mins'));

  const empty = appleHarness();
  const result = await empty.api.syncAppleHealth('user-a', 7);
  assert.deepEqual(empty.rpc[0][1], { p_provider: 'apple_health', p_connection_id: 'connection-a', p_complete: true, p_metrics: [], p_sleep: [] }, 'completed empty read sends no records to overwrite');
  assert.equal(result.readableData, false, 'empty reads must not claim readable health data');
});

test('account isolation: a sync started by A is discarded if B is signed in before the upload', async () => {
  const h = appleHarness({ workouts: [[DAY, 20]] });
  let release; h.gate = new Promise((r) => { release = r; });
  const pending = h.api.syncAppleHealth('user-a', 7);
  await new Promise((r) => setTimeout(r, 0));
  h.session = 'user-b';
  release();
  await assert.rejects(pending, (e) => e.name === 'StaleHealthSyncError');
  assert.equal(h.rpc.length, 0, "A's data is never uploaded under B's session");
  assert.equal(h.updates.length, 0);
});

test('disconnect cancels in-flight work and removes the link; later syncs for the old run are dropped', async () => {
  const h = appleHarness({ workouts: [[DAY, 20]] });
  let release; h.gate = new Promise((r) => { release = r; });
  const pending = h.api.syncAppleHealth('user-a', 7);
  await new Promise((r) => setTimeout(r, 0));
  await h.api.disconnectAppleHealth('user-a');
  release();
  await assert.rejects(pending, (e) => e.name === 'StaleHealthSyncError');
  assert.equal(h.rpc.length, 0);
  assert.deepEqual(h.deletes, ['user_integrations']);
});

test('calendar: workout days follow the saved account timezone', async () => {
  const london = appleHarness({ timezone: 'Europe/London', workouts: [[60 * 60_000, 20]] });
  const karachi = appleHarness({ timezone: 'Asia/Karachi', workouts: [[60 * 60_000, 20]] });
  await london.api.syncAppleHealth('user-a', 7);
  await karachi.api.syncAppleHealth('user-a', 7);
  const day = (h) => h.rpc[0][1].p_metrics.find((m) => m.metric_type === 'active_mins' && m.value > 0).recorded_at;
  const expected = (tz) => `${loadCore().dayKeyIn(tz, Date.now() - 60 * 60_000)}T00:00:00.000Z`;
  assert.equal(day(london), expected('Europe/London'));
  assert.equal(day(karachi), expected('Asia/Karachi'));
});

test('wiring: logout/account switch invalidate syncs; hooks ignore stale results; Health Connect mirrors the rules', () => {
  const auth = read('contexts/AuthContext.tsx');
  assert.match(auth, /setOnboarding\(null\);\s*setDeletionPendingOwner\(null\);\s*\/\/ Discard any native health read[^\n]*\n\s*invalidateHealthSyncs\(\);/);
  assert.match(auth, /setPendingEnrollment\(null\);\s*invalidateHealthSyncs\(\);/);
  for (const hook of ['hooks/useAppleHealth.ts', 'hooks/useHealthConnect.ts']) {
    const src = read(hook);
    assert.ok((src.match(/owner\.current !== userId/g) ?? []).length >= 4, hook);
    assert.match(src, /const disconnect = useCallback/);
  }
  const hc = read('lib/healthConnect.ts');
  assert.doesNotMatch(hc, /RestingHeartRate|resting_hr/);
  assert.match(hc, /aggregateGroupByDuration\(\{\s*recordType: 'Steps'/);
  assert.match(hc, /readAllRecords\(\s*healthConnect,\s*'ExerciseSession'/);
  assert.match(hc, /reconcileMetric\('active_mins', exercise, windowDays, true\)/, 'Health Connect confirms permission, so empty reads are genuine zeros');
  assert.match(hc, /await guard\.assertCurrent\(\);[\s\S]*?const \{ data, error \} = await healthClient\.rpc\('sync_native_health_daily_data'/);
  const screen = read('screens/subscreens/HealthPermissionsScreen.tsx');
  assert.match(screen, /isAndroid \? 'Connected' : 'Linked'/);
  assert.doesNotMatch(screen, /<InlineFormError/);
  assert.match(screen, /Disconnecting stops future imports/);
  assert.match(screen, /Your saved data is kept/);
  assert.doesNotMatch(screen, /Resting heart rate/);
});

test('wiring: routine syncs pick the window from the per-account schedule and record only successful extended runs', () => {
  for (const [file, provider, fn] of [['lib/appleHealth.ts', 'apple_health', 'syncAppleHealth'], ['lib/healthConnect.ts', 'health_connect', 'syncHealthConnect']]) {
    const src = read(file);
    const expected = [
      `  const days = options.days ?? await nextRefreshDays('${provider}', userId);`,
      '  await guard.assertCurrent();',
      '',
      `  const result = await ${fn}(userId, days);`,
      '  await guard.assertCurrent();',

    ].join('\n');
    assert.ok(src.replace(/\r\n/g, '\n').includes(expected), file);
    assert.ok(src.includes(`await markRefreshCompleted('${provider}', userId, windowDays)`));
  }
  const store = read('lib/healthRefreshWindow.ts');
  assert.ok(store.includes('dadhealth.health.extended.v1.${provider}.${userId}'), 'per account and provider');
  assert.ok(store.includes('if (days < EXTENDED_WINDOW_DAYS) return;'), 'routine syncs do not reset the schedule');
});

test('a server "not linked" rejection stops the sync with a clear state instead of a generic retry', async () => {
  const h = appleHarness({ workouts: [[DAY, 20]] });
  // The post-migration server answer for a device whose link was removed elsewhere.
  h.rpcError = 'integration_not_connected';
  await assert.rejects(h.api.syncAppleHealth('user-a', 7), (e) => e.name === 'AppleHealthError' && e.code === 'not_connected');
  assert.equal(h.updates.length, 0, 'no "last synced" stamp after a rejected upload');
  const src = read('lib/appleHealth.ts');
  assert.match(src, /if \(error\?\.message === 'integration_not_connected'\) \{\s*await guard\.assertCurrent\(\);\s*throw new AppleHealthError\('not_connected'/);
  assert.match(read('lib/healthConnect.ts'), /throw new HealthConnectError\('not_connected'/);
  for (const hook of ['hooks/useAppleHealth.ts', 'hooks/useHealthConnect.ts']) {
    const text = read(hook);
    assert.match(text, /is no longer linked to this account\. Connect again to resume syncing\./, hook);
    assert.match(text, /caughtError\.code === 'not_connected'\) void refresh\(\);/, hook);
  }
});


test('calendar: historical totals survive timezone changes on Apple', async () => {
  const boundary = new Date(Date.now() - 2 * DAY);
  boundary.setUTCHours(0, 0, 0, 0);
  const first = boundary.toISOString().slice(0, 10);

  const h = appleHarness({
    workouts: [[60 * 60_000, 20]],
    changes: [{
      at: boundary.toISOString(),
      timezone: 'UTC',
      weekStart: first
    }]
  });

  await h.api.syncAppleHealth('user-a', 7);

  const rows = h.rpc[0][1].p_metrics;

  assert.ok(rows.length > 0);
  // Reconcile dates on both sides of the timezone transition.
  assert.ok(rows.some(
    row => row.recorded_at.slice(0, 10) < first
  ));

  assert.ok(rows.some(
    row => row.recorded_at.slice(0, 10) >= first
  ));
});

test('calendar: failed calendar read prevents Apple upload', async () => {
  const h = appleHarness({ calendarError: true });

  await assert.rejects(
    h.api.syncAppleHealth('user-a', 7)
  );

  assert.equal(h.rpc.length, 0);
});

test('calendar: invalid timezone prevents Apple upload', async () => {
  const h = appleHarness({ timezone: 'Invalid/Zone' });

  await assert.rejects(
    h.api.syncAppleHealth('user-a', 7)
  );

  assert.equal(h.rpc.length, 0);
});


function loadCalendarDependency(name) {
  assert.equal(name, './checkInCalendar');

  const calendarExports = {};
  const source = readFileSync(
    new URL('../lib/checkInCalendar.ts', import.meta.url),
    'utf8'
  );

  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;

  vm.runInNewContext(compiled, {
    exports: calendarExports,
    Intl,
    Date,
  });

  return calendarExports;
}


test('calendar: changed calendar during Apple sync prevents upload', async () => {
  const h = appleHarness({ calendarChangesDuringRead: true });

  await assert.rejects(
    h.api.syncAppleHealth('user-a', 7),
    /health_calendar_changed/
  );

  assert.equal(h.rpc.length, 0);
});

test('calendar: failed second calendar read prevents Apple upload', async () => {
  const h = appleHarness({ secondCalendarError: true });

  await assert.rejects(
    h.api.syncAppleHealth('user-a', 7)
  );

  assert.equal(h.rpc.length, 0);
});


test('AppleHealth: concurrent requests share one valid sync', async () => {
  const h = appleHarness({ workouts: [[DAY, 20]] });

  let release;
  h.gate = new Promise(resolve => { release = resolve; });

  const first = h.api.syncAppleHealth('user-a', 7);
  const second = h.api.syncAppleHealth('user-a', 7);

  await new Promise(resolve => setTimeout(resolve, 0));

  assert.equal(h.rpc.length, 0);

  release();

  await Promise.all([first, second]);

  assert.equal(h.rpc.length, 1, 'only one upload');
});

test('AppleHealth: A/B/A starts fresh sync and stale cleanup preserves it', async () => {
  const h = appleHarness({ workouts: [[DAY, 20]] });

  let releaseOld;
  h.gate = new Promise(resolve => { releaseOld = resolve; });

  const old = h.api.syncAppleHealth('user-a', 7);
  const stale = assert.rejects(
    old,
    error => error.name === 'StaleHealthSyncError'
  );

  await new Promise(resolve => setTimeout(resolve, 0));

  h.session = 'user-b';
  h.core.invalidateHealthSyncs();

  h.session = 'user-a';
  h.core.invalidateHealthSyncs();

  let releaseFresh;
  h.gate = new Promise(resolve => { releaseFresh = resolve; });

  const fresh = h.api.syncAppleHealth('user-a', 7);

  await new Promise(resolve => setTimeout(resolve, 0));

  // Allow old reads to finish without blocking on the fresh gate.
  const freshGate = h.gate;
  h.gate = null;
  releaseOld();

  await stale;

  assert.equal(h.rpc.length, 0, 'stale operation never uploads');

  h.gate = freshGate;

  // Old cleanup must not remove the fresh active operation.
  const joined = h.api.syncAppleHealth('user-a', 7);

  releaseFresh();

  await Promise.all([fresh, joined]);

  assert.equal(h.rpc.length, 1, 'fresh operation uploads exactly once');
});


test('PERF-03: Apple automatic sync skips recent success but manual refresh bypasses interval', async () => {
  const h = appleHarness();
  await h.api.syncAppleHealthIfConnected('user-a');
  assert.equal(h.rpc.length, 1);

  await h.api.syncAppleHealthIfConnected('user-a');
  assert.equal(h.rpc.length, 1, 'second foreground must not upload');

  await h.api.syncAppleHealthIfConnected('user-a', { force: true, days: 7 });
  assert.equal(h.rpc.length, 2, 'manual refresh must upload');
});

test('PERF-03: Apple failed sync does not suppress retry', async () => {
  const h = appleHarness();
  h.rpcError = 'temporary_failure';
  await assert.rejects(h.api.syncAppleHealthIfConnected('user-a'));
  h.rpcError = null;
  await h.api.syncAppleHealthIfConnected('user-a');
  assert.equal(h.rpc.length, 2);
});

test('PERF-03: Body supports forced refresh for both native providers', () => {
  const screen = read('screens/FitnessScreen.tsx');
  assert.ok(screen.includes("syncAppleHealthIfConnected(user.id, { force: true, days: 7 })"));
  assert.ok(screen.includes("syncHealthConnectIfConnected(user.id, { force: true, days: 7 })"));
});


test('PERF-03: interval expires after 15 minutes', async () => {
  const h = appleHarness();
  const originalNow = Date.now;
  const start = originalNow();

  try {
    Date.now = () => start;
    await h.api.syncAppleHealthIfConnected('user-a');
    assert.equal(h.rpc.length, 1);

    Date.now = () => start + 60_000;
    await h.api.syncAppleHealthIfConnected('user-a');
    assert.equal(h.rpc.length, 1);

    Date.now = () => start + 15 * 60_000 - 1;
    await h.api.syncAppleHealthIfConnected('user-a');
    assert.equal(h.rpc.length, 1);

    Date.now = () => start + 15 * 60_000;
    await h.api.syncAppleHealthIfConnected('user-a');
    assert.equal(h.rpc.length, 2);
  } finally {
    Date.now = originalNow;
  }
});

test('PERF-03: session invalidation discards previous success interval', async () => {
  const h = appleHarness();

  await h.api.syncAppleHealthIfConnected('user-a');
  assert.equal(h.rpc.length, 1);

  h.core.invalidateHealthSyncs();

  await h.api.syncAppleHealthIfConnected('user-a');
  assert.equal(h.rpc.length, 2);
});

test('syncAppleHealth stamps only after workout import and keeps failed attempts retryable',async()=>{
  const h=appleHarness({workouts:[[DAY,20,'session']]});
  h.workout=true;
  h.workoutError=Error('import failed');
  await assert.rejects(h.api.syncAppleHealth('user-a'),/import failed/);
  assert.equal(h.stale,'user-a', 'daily saves remain visible after a failed workout import');
  h.stale=null;
  const calls=()=>h.rpc;
  assert.equal(calls()[0][1].p_complete,false);
  assert.equal(calls()[1][0],'sync_imported_workouts');
  h.workoutError=null;
  const result=await h.api.syncAppleHealthIfConnected('user-a');
  assert.ok(result.syncedAt);
  assert.equal(h.stale,'user-a');
  assert.equal(calls().at(-2)[0],'sync_imported_workouts');
  assert.equal(calls().at(-1)[1].p_complete,true);
  assert.equal(calls().at(-1)[1].p_metrics.length,0);
});

test('syncAppleHealth incomplete weight work cannot stamp or suppress retry', async()=>{
  const h=appleHarness();
  await h.api.syncAppleHealth('user-a');
  for (const weight of [{importFailed:true},{exportConflict:true},{writePermission:true,pending:true}]) {
    h.weight=weight;
    const partial=await h.api.syncAppleHealth('user-a');
    assert.equal(partial.syncedAt,null);
    h.weight=null;
    assert.ok((await h.api.syncAppleHealthIfConnected('user-a')).syncedAt);
  }
});

test('syncAppleHealth joining seven-day work cannot record thirty days',async()=>{
  const h=appleHarness();
  let release;
  h.gate=new Promise(resolve=>release=resolve);
  const short=h.api.syncAppleHealth('user-a',7);
  const extended=h.api.syncAppleHealthIfConnected('user-a',{force:true,days:30});
  await new Promise(resolve=>setImmediate(resolve));
  release();
  await Promise.all([short,extended]);
  assert.notEqual(h.completedDays,30);
  await h.api.syncAppleHealthIfConnected('user-a',{force:true,days:30});
  assert.equal(h.completedDays,30);
});
