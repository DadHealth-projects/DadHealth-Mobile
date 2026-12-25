import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const read = path =>
  readFileSync(new URL('../' + path, import.meta.url), 'utf8');

const source = read('lib/dailyHealthBreakdown.ts');
const hook = read('hooks/useDailyHealthBreakdown.ts');
const component = read('components/DailyHealthBreakdown.tsx');
const screen = read('screens/subscreens/DailyHealthDataScreen.tsx');
const body = read('screens/FitnessScreen.tsx');

const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;

let generation = 0;
let sessionOwner = 'account-a';
let rpcHandler;

const exports = {};

vm.runInNewContext(compiled, {
  exports,
  require(name) {
    if (name === './healthSyncCore') {
      return {
        getHealthSyncGeneration: () => generation,
      };
    }

    if (name === './supabase') {
      return {
        supabase: {
          auth: {
            getSession: async () => ({
              data: {
                session: {
                  user: { id: sessionOwner },
                },
              },
              error: null,
            }),
          },
          rpc: (...args) => rpcHandler(...args),
        },
      };
    }

    throw new Error('Unexpected import: ' + name);
  },
});

const {
  parseDailyHealthBreakdown: parse,
  getDailyHealthBreakdown: get,
} = exports;

function fixture() {
  return Array.from({ length: 7 }, (_, i) => ({
    activity_date: new Date(
      Date.UTC(2026, 11, 4 - i)
    ).toISOString().slice(0, 10),
    steps: null,
    steps_source: null,
    sleep_hours: null,
    sleep_source: null,
    imported_minutes: null,
    imported_source: null,
    manual_minutes: 0,
    workout_minutes: 0,
    effective_minutes: 0,
    movement_points: 0,
    sleep_points: 0,
    activity_points: 0,
  }));
}

test('health breakdown preserves missing and recorded zero', () => {
  const rows = fixture();

  rows[0].steps = 0;
  rows[0].steps_source = 'manual';
  rows[0].imported_minutes = 0;
  rows[0].imported_source = 'apple_health';
  rows[2].manual_minutes = rows[2].effective_minutes = 15;

  const result = parse(rows);

  assert.equal(result.length, 7);
  assert.equal(result[0].steps, 0);
  assert.equal(result[1].steps, null);
  assert.equal(result[0].sleep_hours, null);
  assert.equal(result[0].effective_minutes, 0);
  assert.equal(result[1].effective_minutes, null);
  assert.equal(result[2].effective_minutes, 15);
});

test('health breakdown accepts valid server numeric values', () => {
  const rows = fixture();

  Object.assign(rows[0], {
    steps: '8000',
    steps_source: 'apple_health',
    sleep_hours: '7.5',
    sleep_source: 'apple_health',
    imported_minutes: '60',
    imported_source: 'apple_health',
    effective_minutes: '60',
    movement_points: '2',
    sleep_points: '1.875',
    activity_points: '3.875',
  });

  const [row] = parse(rows);

  assert.equal(row.steps, 8000);
  assert.equal(row.sleep_hours, 7.5);
  assert.equal(row.activity_points, 3.875);
});

test('health breakdown rejects invalid numeric values', () => {
  for (const value of [-1, Infinity, NaN, '', true, undefined]) {
    const rows = fixture();
    rows[0].steps = value;

    assert.throws(
      () => parse(rows),
      /invalid_health_breakdown/
    );
  }
});

test('health breakdown rejects invalid dates and ordering', () => {
  for (const date of [
    '2026-02-30',
    '2026-12-03',
    '2026-12-10',
    'invalid',
  ]) {
    const rows = fixture();
    rows[0].activity_date = date;

    assert.throws(
      () => parse(rows),
      /invalid_health_breakdown/
    );
  }

  assert.throws(
    () => parse(fixture().slice(0, 6)),
    /invalid_health_breakdown/
  );
});

test('health breakdown rejects invalid points and sleep bounds', () => {
  for (const [key, value] of [
    ['movement_points', 2.1],
    ['sleep_points', 2.1],
    ['activity_points', 4.1],
    ['activity_points', 1],
    ['sleep_hours', 25],
  ]) {
    const rows = fixture();
    rows[0][key] = value;

    assert.throws(
      () => parse(rows),
      /invalid_health_breakdown/
    );
  }
});

test('health breakdown RPC does not accept a client account ID', async () => {
  generation = 0;
  sessionOwner = 'account-a';

  rpcHandler = async (...args) => {
    assert.deepEqual(args, ['get_daily_health_breakdown_v2']);
    return { data: fixture(), error: null };
  };

  assert.equal((await get('account-a')).length, 7);
});

test('health breakdown rejects a mismatched initial session', async () => {
  sessionOwner = 'account-b';

  rpcHandler = async () => {
    assert.fail('RPC must not execute for a mismatched session');
  };

  await assert.rejects(
    get('account-a'),
    /health_breakdown_session_changed/
  );
});

test('health breakdown rejects an account change during RPC', async () => {
  sessionOwner = 'account-a';

  rpcHandler = async () => {
    sessionOwner = 'account-b';
    return { data: fixture(), error: null };
  };

  await assert.rejects(
    get('account-a'),
    /health_breakdown_session_changed/
  );
});

test('health breakdown rejects A/B/A generation invalidation', async () => {
  sessionOwner = 'account-a';
  generation = 0;

  rpcHandler = async () => {
    sessionOwner = 'account-b';
    generation += 1;

    sessionOwner = 'account-a';
    generation += 1;

    return { data: fixture(), error: null };
  };

  await assert.rejects(
    get('account-a'),
    /health_breakdown_session_changed/
  );
});

test('health breakdown hook guards stale responses and snapshots', () => {
  assert.ok(hook.includes('request.current === id'));
  assert.ok(hook.includes('owner.current === userId'));
  assert.ok(hook.includes('generation === getHealthSyncGeneration()'));
  assert.ok(hook.includes('snapshot?.owner === userId'));
  assert.ok(hook.includes('if (!isCurrent()) return;'));
});

test('health breakdown screen integrates refresh and account key', () => {
  assert.ok(screen.includes('useDailyHealthBreakdown(user?.id)'));
  assert.ok(hook.includes('useFocusEffect(useCallback('));
  assert.ok(hook.includes('subscribeHealthDataChanges'));
  assert.ok(!body.includes('useDailyHealthBreakdown'));
  assert.ok(body.includes("navigation.navigate('DailyHealthData')"));
  assert.ok(read('navigation/AppNavigator.tsx').includes('component={DailyHealthDataScreen}'));
  assert.ok(screen.includes('key={user.id}'));
  assert.ok(screen.includes('healthBreakdown.syncAndRefresh()'));
});

test('health breakdown UI conditionally exposes active scoring points', () => {
  assert.ok(component.includes('Not recorded'));
  assert.ok(component.includes('Apple Health'));
  assert.ok(component.includes('Health Connect'));
  assert.ok(component.includes('Manually logged'));
  assert.ok(component.includes('selected?.score_model_version'));
  assert.ok(component.includes('isDailyHealthV4('));
  assert.ok(component.includes('isDailyHealthV5(selected?.score_model_version)'));
  assert.ok(component.includes('detail={showPoints'));
  assert.ok(component.includes('{showPoints ? ('));
  assert.ok(component.includes('selected.movement_points'));
  assert.ok(component.includes('selected.sleep_points'));
  assert.ok(component.includes('selected.activity_points'));
});


test('V4 health breakdown preserves model metadata', () => {
  const rows = fixture().map(row => ({
    ...row,
    score_model_version: 'daily_health_70_30_95_v4',
  }));

  assert.ok(parse(rows).every(row =>
    row.score_model_version === 'daily_health_70_30_95_v4'
  ));
});

test('V5 keeps the original daily movement and sleep contributions without rescaling', () => {
  const rows = fixture().map(row => ({ ...row, score_model_version: 'daily_health_70_30_95_v5' }));
  assert.deepEqual(parse(rows).map(({ score_model_version, ...row }) => {
    assert.equal(score_model_version, 'daily_health_70_30_95_v5');
    return row;
  }), parse(fixture()).map(({ score_model_version, ...row }) => row));
});

test('legacy health breakdown does not invent model metadata', () => {
  assert.ok(parse(fixture()).every(row =>
    row.score_model_version === null
  ));
});

test('health breakdown rejects inconsistent model metadata', () => {
  const rows = fixture();

  rows[0].score_model_version = 'daily_health_70_30_95_v4';

  assert.throws(
    () => parse(rows),
    /invalid_health_breakdown/
  );
});

test('health breakdown falls back when V2 RPC is unavailable', async () => {
  generation = 0;
  sessionOwner = 'account-a';

  const calls = [];

  rpcHandler = async name => {
    calls.push(name);

    if (name === 'get_daily_health_breakdown_v2') {
      return {
        data: null,
        error: {
          code: 'PGRST202',
          message: 'Missing get_daily_health_breakdown_v2',
        },
      };
    }

    return { data: fixture(), error: null };
  };

  const rows = await get('account-a');

  assert.deepEqual(calls, [
    'get_daily_health_breakdown_v2',
    'get_daily_health_breakdown',
  ]);

  assert.ok(rows.every(row => row.score_model_version === null));
});

test('health breakdown does not fall back after permission denial', async () => {
  generation = 0;
  sessionOwner = 'account-a';

  let calls = 0;

  rpcHandler = async name => {
    calls += 1;
    assert.equal(name, 'get_daily_health_breakdown_v2');

    return {
      data: null,
      error: { code: '42501', message: 'Forbidden' },
    };
  };

  await assert.rejects(get('account-a'), { code: '42501' });
  assert.equal(calls, 1);
});

test('health breakdown blocks fallback after account switching', async () => {
  generation = 0;
  sessionOwner = 'account-a';

  let calls = 0;

  rpcHandler = async name => {
    calls += 1;
    sessionOwner = 'account-b';
    generation += 1;

    return {
      data: null,
      error: {
        code: 'PGRST202',
        message: 'Missing get_daily_health_breakdown_v2',
      },
    };
  };

  await assert.rejects(
    get('account-a'),
    /health_breakdown_session_changed/
  );

  assert.equal(calls, 1);
});

test('Daily Health preserves cached data across navigation', () => {
  assert.ok(hook.includes('let cachedSnapshot: BreakdownState | null'));
  assert.ok(hook.includes('cachedSnapshot?.owner !== userId'));
  assert.ok(hook.includes('cachedSnapshot?.generation !== getHealthSyncGeneration()'));
  assert.ok(hook.includes('cachedSnapshot = nextSnapshot'));
  assert.ok(hook.includes('if (cached) {'));
  assert.ok(!hook.includes('AppState.addEventListener'));
  assert.ok(hook.includes('if (cacheDirty && !syncLock.current) void refresh(true)'));
});

test('Daily Health pull-to-refresh forces native sync on both platforms', () => {
  assert.match(hook, /syncAppleHealthIfConnected\(userId,\s*\{\s*force: true/);
  assert.match(hook, /syncHealthConnectIfConnected\(userId,\s*\{\s*force: true/);
  assert.ok(screen.includes('refreshing={healthBreakdown.refreshing}'));
  assert.ok(screen.includes('onRefresh={() => void healthBreakdown.syncAndRefresh()}'));
  assert.ok(hook.includes('if (!silent) setLoading(true)'));
  assert.ok(hook.includes('syncLock.current'));
});
