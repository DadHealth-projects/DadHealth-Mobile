import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const compile = file => ts.transpileModule(readFileSync(new URL('../lib/' + file, import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
function harness({ revoked = false, fails = false, partial = false, changes = [], calendarError = false, calendarChangesDuringRead = false, secondCalendarError = false, initialPermissions = null, finalPermissions = null } = {}) {
  const core = {}, exports = {}, calls = [];
  const h = { session: 'a', gate: null, core, calls };
  vm.runInNewContext(compile('healthSyncCore.ts'), { require: loadCalendarDependency, exports: core });
  let calendarReads = 0;
  const calendar = {};
  vm.runInNewContext(
    compile('checkInCalendar.ts'),
    { exports: calendar }
  );
  let checks = 0;
  const native = {
    SdkAvailabilityStatus: { SDK_AVAILABLE: 3 }, getSdkStatus: async () => 3, initialize: async () => true,
    getGrantedPermissions: async () => {
      checks += 1;

      const defaults = partial
        ? ['Steps']
        : ['Steps', 'ExerciseSession', 'SleepSession'];

      const permissions = checks > 1
        ? (revoked ? [] : finalPermissions ?? initialPermissions ?? defaults)
        : (initialPermissions ?? defaults);

      return permissions.map(recordType => ({
        recordType,
        accessType: 'read'
      }));
    },
    aggregateGroupByDuration: async () => {
      if (h.gate) await h.gate;
      if (fails) throw new Error('native failure');
      return [];
    },
    readRecords: async type => ({ records: type === 'ExerciseSession' && h.workout ? [{
      metadata:{id:'session'}, startTime:new Date(Date.now()-60000), endTime:new Date(),
    }]:[] }),
  };
  const client = {
    from: table => { const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: table === 'user_profile' ? { timezone: 'Europe/London' } : { id: 'fixture-link' }, error: null }) }; return q; },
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

        return {
          data: calendarError
            ? null
            : { timezone: 'Europe/London', changes },
          error: calendarError
            ? new Error('calendar unavailable')
            : null
        };
      }
      calls.push({ name, args });
      if (name === 'sync_imported_workouts') return {data:0,error:h.workoutError};
      return { data: { synced_at: args.p_complete ? '2026-11-26T12:00:00Z' : null }, error: null }; },
  };
  vm.runInNewContext(compile('healthConnect.ts'), { exports, Date, __DEV__: false, require: name => ({
    'react-native': { Platform: { OS: 'android' }, NativeModules: {}, TurboModuleRegistry: { get: () => ({}) } },
    'react-native-health-connect': native,
    './healthSyncCore': core,
    './healthConnectWeight': {
      syncHealthConnectWeights: async () => h.weight ?? ({
        imported: 0,
        exported: 0,
        importFailed: false,
        exportConflict: false,
        writePermission: false,
        pending: false,
      }),
    },
    './importedWorkouts': (() => {
      const exports = {};
      vm.runInNewContext(compile('importedWorkouts.ts'), { exports, Date });
      return exports;
    })(),
    './checkInCalendar': calendar,
    './healthTransport': { healthTransport: async () => ({ client, guard: core.createHealthSyncGuard('a', async () => h.session) }) },
    './supabase': { supabase: client },
    './healthDataChanges': { notifyHealthDataChanged() {} },
    './dashboardFreshness': { markDashboardStale: id => { h.stale = id; } },
    './healthRefreshWindow': { nextRefreshDays: async () => 7, markRefreshCompleted: async (_,owner,days) => { h.completedDays = days; } },
  })[name] ?? assert.fail(name) });
  h.api = exports;
  return h;
}
test('permission withdrawal during read prevents upload and last-success stamp', async () => {
  const h = harness({ revoked: true });
  await assert.rejects(h.api.syncHealthConnect('a'), e => e.code === 'permission_denied');
  assert.equal(h.calls.length, 0);
});
test('partial grant uploads only permitted totals and uses server success timestamp', async () => {
  const h = harness({ partial: true });
  const result = await h.api.syncHealthConnect('a');
  assert.ok(h.calls[0].args.p_metrics.length > 0);
  assert.ok(h.calls[0].args.p_metrics.every(m => m.metric_type === 'steps'));
  assert.equal(h.calls[0].args.p_sleep.length, 0);
  assert.equal(result.syncedAt, '2026-11-26T12:00:00Z');
});
test('partial provider failure preserves successful types without stamping a full sync', async () => {
  const h = harness({ fails: true });
  await assert.rejects(h.api.syncHealthConnect('a'), /health_read_incomplete/);
  assert.equal(h.calls[0].args.p_complete, false);
  assert.ok(h.calls[0].args.p_metrics.every(m => m.metric_type === 'active_mins'));
});


test('calendar: historical totals survive timezone changes on Android', async () => {
  const boundary = new Date(Date.now() - 2 * 86_400_000);
  boundary.setUTCHours(0, 0, 0, 0);
  const first = boundary.toISOString().slice(0, 10);

  const h = harness({
    changes: [{
      at: boundary.toISOString(),
      timezone: 'UTC',
      weekStart: first
    }]
  });

  await h.api.syncHealthConnect('a');

  const rows = h.calls[0].args.p_metrics;

  assert.ok(rows.length > 0);
  // Reconcile dates on both sides of the timezone transition.
  assert.ok(rows.some(
    row => row.recorded_at.slice(0, 10) < first
  ));

  assert.ok(rows.some(
    row => row.recorded_at.slice(0, 10) >= first
  ));
});

test('calendar: failed calendar read prevents Android upload', async () => {
  const h = harness({ calendarError: true });

  await assert.rejects(
    h.api.syncHealthConnect('a')
  );

  assert.equal(h.calls.length, 0);
});

test('calendar: invalid timezone prevents Android upload', async () => {
  const h = harness({
    changes: [{
      at: '2026-01-01T00:00:00Z',
      timezone: 'Invalid/Zone',
      weekStart: '2026-01-01'
    }]
  });

  await assert.rejects(
    h.api.syncHealthConnect('a')
  );

  assert.equal(h.calls.length, 0);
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


test('calendar: changed calendar during Android sync prevents upload', async () => {
  const h = harness({ calendarChangesDuringRead: true });

  await assert.rejects(
    h.api.syncHealthConnect('a'),
    /health_calendar_changed/
  );

  assert.equal(h.calls.length, 0);
});

test('calendar: failed second calendar read prevents Android upload', async () => {
  const h = harness({ secondCalendarError: true });

  await assert.rejects(
    h.api.syncHealthConnect('a')
  );

  assert.equal(h.calls.length, 0);
});


test('permissions: withdrawing sleep preserves other metrics without success stamp', async () => {
  const h = harness({
    finalPermissions: ['Steps', 'ExerciseSession']
  });

  await assert.rejects(
    h.api.syncHealthConnect('a'),
    /health_read_incomplete/
  );

  assert.equal(h.calls.length, 1);

  const args = h.calls[0].args;

  assert.equal(args.p_complete, false);
  assert.equal(args.p_sleep.length, 0);
  assert.ok(args.p_metrics.some(m => m.metric_type === 'steps'));
  assert.ok(args.p_metrics.some(m => m.metric_type === 'active_mins'));
});

test('permissions: withdrawing steps preserves sleep and workout reconciliation', async () => {
  const h = harness({
    finalPermissions: ['ExerciseSession', 'SleepSession']
  });

  await assert.rejects(
    h.api.syncHealthConnect('a'),
    /health_read_incomplete/
  );

  assert.equal(h.calls.length, 1);

  const args = h.calls[0].args;

  assert.equal(args.p_complete, false);
  assert.ok(args.p_metrics.length > 0);
  assert.ok(args.p_metrics.every(m => m.metric_type === 'active_mins'));
  assert.ok(args.p_sleep.length > 0);
});

test('permissions: newly granted types wait until the next sync', async () => {
  const h = harness({
    initialPermissions: ['Steps'],
    finalPermissions: ['Steps', 'ExerciseSession', 'SleepSession']
  });

  await assert.rejects(
    h.api.syncHealthConnect('a'),
    /health_read_incomplete/
  );

  assert.equal(h.calls.length, 1);

  const args = h.calls[0].args;

  assert.equal(args.p_complete, false);
  assert.ok(args.p_metrics.length > 0);
  assert.ok(args.p_metrics.every(m => m.metric_type === 'steps'));
  assert.equal(args.p_sleep.length, 0);
});

test('permissions: replacing all original grants cannot stamp success', async () => {
  const h = harness({
    initialPermissions: ['Steps'],
    finalPermissions: ['SleepSession']
  });

  await assert.rejects(
    h.api.syncHealthConnect('a'),
    /health_read_incomplete/
  );

  assert.equal(h.calls.length, 1);

  const args = h.calls[0].args;

  assert.equal(args.p_complete, false);
  assert.equal(args.p_metrics.length, 0);
  assert.equal(args.p_sleep.length, 0);
});


test('HealthConnect: concurrent requests share one valid sync', async () => {
  const h = harness({ partial: true });

  let release;
  h.gate = new Promise(resolve => { release = resolve; });

  const first = h.api.syncHealthConnect('a', 7);
  const second = h.api.syncHealthConnect('a', 7);

  await new Promise(resolve => setTimeout(resolve, 0));

  assert.equal(h.calls.length, 0);

  release();

  await Promise.all([first, second]);

  assert.equal(h.calls.length, 1, 'only one upload');
});

test('HealthConnect: A/B/A starts fresh sync and stale cleanup preserves it', async () => {
  const h = harness({ partial: true });

  let releaseOld;
  h.gate = new Promise(resolve => { releaseOld = resolve; });

  const old = h.api.syncHealthConnect('a', 7);
  const stale = assert.rejects(
    old,
    error => error.name === 'StaleHealthSyncError'
  );

  await new Promise(resolve => setTimeout(resolve, 0));

  h.session = 'b';
  h.core.invalidateHealthSyncs();

  h.session = 'a';
  h.core.invalidateHealthSyncs();

  let releaseFresh;
  h.gate = new Promise(resolve => { releaseFresh = resolve; });

  const fresh = h.api.syncHealthConnect('a', 7);

  await new Promise(resolve => setTimeout(resolve, 0));

  // Allow old reads to finish without blocking on the fresh gate.
  const freshGate = h.gate;
  h.gate = null;
  releaseOld();

  await stale;

  assert.equal(h.calls.length, 0, 'stale operation never uploads');

  h.gate = freshGate;

  // Old cleanup must not remove the fresh active operation.
  const joined = h.api.syncHealthConnect('a', 7);

  releaseFresh();

  await Promise.all([fresh, joined]);

  assert.equal(h.calls.length, 1, 'fresh operation uploads exactly once');
});


test('PERF-03: Android automatic sync skips recent success but manual refresh bypasses interval', async () => {
  const h = harness({ partial: true });
  await h.api.syncHealthConnectIfConnected('a');
  assert.equal(h.calls.length, 1);

  await h.api.syncHealthConnectIfConnected('a');
  assert.equal(h.calls.length, 1, 'second foreground must not upload');

  await h.api.syncHealthConnectIfConnected('a', { force: true, days: 7 });
  assert.equal(h.calls.length, 2, 'manual refresh must upload');
});


test('PERF-03: interval expires after 15 minutes', async () => {
  const h = harness({ partial: true });
  const originalNow = Date.now;
  const start = originalNow();

  try {
    Date.now = () => start;
    await h.api.syncHealthConnectIfConnected('a');
    assert.equal(h.calls.length, 1);

    Date.now = () => start + 60_000;
    await h.api.syncHealthConnectIfConnected('a');
    assert.equal(h.calls.length, 1);

    Date.now = () => start + 15 * 60_000 - 1;
    await h.api.syncHealthConnectIfConnected('a');
    assert.equal(h.calls.length, 1);

    Date.now = () => start + 15 * 60_000;
    await h.api.syncHealthConnectIfConnected('a');
    assert.equal(h.calls.length, 2);
  } finally {
    Date.now = originalNow;
  }
});

test('PERF-03: session invalidation discards previous success interval', async () => {
  const h = harness({ partial: true });

  await h.api.syncHealthConnectIfConnected('a');
  assert.equal(h.calls.length, 1);

  h.core.invalidateHealthSyncs();

  await h.api.syncHealthConnectIfConnected('a');
  assert.equal(h.calls.length, 2);
});

test('syncHealthConnect stamps only after workout import and keeps failed attempts retryable',async()=>{
  const h=harness();
  h.workout=true;
  h.workoutError=Error('import failed');
  await assert.rejects(h.api.syncHealthConnect('a'),/import failed/);
  assert.equal(h.stale,'a', 'daily saves remain visible after a failed workout import');
  h.stale=null;
  const calls=()=>h.calls.map(({name,args})=>[name,args]);
  assert.equal(calls()[0][1].p_complete,false);
  assert.equal(calls()[1][0],'sync_imported_workouts');
  h.workoutError=null;
  const result=await h.api.syncHealthConnectIfConnected('a');
  assert.ok(result.syncedAt);
  assert.equal(h.stale,'a');
  assert.equal(calls().at(-2)[0],'sync_imported_workouts');
  assert.equal(calls().at(-1)[1].p_complete,true);
  assert.equal(calls().at(-1)[1].p_metrics.length,0);
});

test('syncHealthConnect incomplete weight work cannot stamp or suppress retry', async()=>{
  const h=harness();
  await h.api.syncHealthConnect('a');
  for (const weight of [{importFailed:true},{exportConflict:true},{writePermission:true,pending:true}]) {
    h.weight=weight;
    const partial=await h.api.syncHealthConnect('a');
    assert.equal(partial.syncedAt,null);
    h.weight=null;
    assert.ok((await h.api.syncHealthConnectIfConnected('a')).syncedAt);
  }
});

test('syncHealthConnect joining seven-day work cannot record thirty days',async()=>{
  const h=harness();
  let release;
  h.gate=new Promise(resolve=>release=resolve);
  const short=h.api.syncHealthConnect('a',7);
  const extended=h.api.syncHealthConnectIfConnected('a',{force:true,days:30});
  await new Promise(resolve=>setImmediate(resolve));
  release();
  await Promise.all([short,extended]);
  assert.notEqual(h.completedDays,30);
  await h.api.syncHealthConnectIfConnected('a',{force:true,days:30});
  assert.equal(h.completedDays,30);
});
