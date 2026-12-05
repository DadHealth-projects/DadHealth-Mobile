import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const exports = {};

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

vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../lib/healthSyncCore.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { require: loadCalendarDependency, exports, Intl, Date, Math, Number, Map, Object, String, Array, Error });
const core = exports;
const plain = (v) => JSON.parse(JSON.stringify(v instanceof Map ? Object.fromEntries(v) : v));
const at = (iso) => Date.parse(iso);
const H = 3_600_000, M = 60_000;

test('account calendar: day keys follow the account zone, not UTC or the phone', () => {
  assert.equal(core.dayKeyIn('Europe/London', at('2026-11-24T23:30:00Z')), '2026-11-24');
  assert.equal(core.dayKeyIn('Asia/Karachi', at('2026-11-24T23:30:00Z')), '2026-11-25', 'UTC+5 is already the next day');
  assert.equal(core.dayKeyIn('America/New_York', at('2026-11-25T03:00:00Z')), '2026-11-24');
  assert.equal(core.dayKeyIn('Asia/Kolkata', at('2026-11-24T18:31:00Z')), '2026-11-25', 'half-hour offset');
});

test('DST: account midnight is found correctly on the clock-change days (25 h and 23 h days)', () => {
  assert.equal(new Date(core.startOfDayIn('Europe/London', '2026-10-25')).toISOString(), '2026-10-24T23:00:00.000Z', 'BST midnight');
  assert.equal(new Date(core.startOfDayIn('Europe/London', '2026-10-26')).toISOString(), '2026-10-26T00:00:00.000Z', 'GMT midnight');
  assert.equal(new Date(core.startOfDayIn('Europe/London', '2026-03-29')).toISOString(), '2026-03-29T00:00:00.000Z');
  assert.equal(new Date(core.startOfDayIn('Europe/London', '2026-03-30')).toISOString(), '2026-03-29T23:00:00.000Z');
  const minutes = core.minutesByDay([[at('2026-10-24T23:00:00Z'), at('2026-10-26T00:00:00Z')]], 'Europe/London');
  assert.deepEqual(plain(minutes), { '2026-10-25': 25 * 60 }, 'the autumn clock-change day has 25 hours');
});

test('workouts: overlapping records (watch + phone) count once; separate ones add up', () => {
  const run = [at('2026-11-24T07:00:00Z'), at('2026-11-24T07:30:00Z')];
  const watchCopy = [at('2026-11-24T07:05:00Z'), at('2026-11-24T07:35:00Z')];
  const evening = [at('2026-11-24T18:00:00Z'), at('2026-11-24T18:20:00Z')];
  assert.deepEqual(plain(core.minutesByDay([run, watchCopy, evening], 'Europe/London')), { '2026-11-24': 55 });
  assert.deepEqual(plain(core.minutesByDay([run, run, run], 'Europe/London')), { '2026-11-24': 30 }, 'repeated import of the same record');
});

test('workouts crossing account midnight are split between the two days', () => {
  const late = [at('2026-11-24T23:40:00Z'), at('2026-11-25T00:10:00Z')];
  assert.deepEqual(plain(core.minutesByDay([late], 'Europe/London')), { '2026-11-24': 20, '2026-11-25': 10 });
  assert.deepEqual(plain(core.minutesByDay([late], 'Asia/Karachi')), { '2026-11-25': 30 }, 'same workout, different account zone');
});

test('sleep: overnight sleep counts on the wake day; naps add to their own day; overlaps from two sources count once', () => {
  const night = [at('2026-11-24T22:30:00Z'), at('2026-11-25T06:30:00Z')];
  const watchNight = [at('2026-11-24T22:45:00Z'), at('2026-11-25T06:40:00Z')];
  const nap = [at('2026-11-25T13:00:00Z'), at('2026-11-25T13:30:00Z')];
  const prior = [at('2026-11-23T23:00:00Z'), at('2026-11-24T07:00:00Z')];
  assert.deepEqual(plain(core.sleepHoursByWakeDay([night, watchNight, nap, prior], 'Europe/London')), { '2026-11-24': 8, '2026-11-25': 8.7 });
});

test('steps from 15-minute slices are bucketed into account days', () => {
  const slices = [
    { start: at('2026-11-24T23:30:00Z'), value: 100 },
    { start: at('2026-11-24T23:45:00Z'), value: 50 },
    { start: at('2026-11-25T00:00:00Z'), value: 25 },
  ];
  assert.deepEqual(plain(core.sumSlicesByDay(slices, 'Europe/London')), { '2026-11-24': 150, '2026-11-25': 25 });
  assert.deepEqual(plain(core.sumSlicesByDay(slices, 'Asia/Karachi')), { '2026-11-25': 175 });
});

test('reconciliation: failed reads and missing permission never send anything (history is kept)', () => {
  const days = ['2026-11-23', '2026-11-24', '2026-11-25'];
  assert.deepEqual(plain(core.reconcileMetric('steps', { state: 'failed' }, days)), []);
  assert.deepEqual(plain(core.reconcileMetric('steps', { state: 'not_permitted' }, days)), []);
  assert.deepEqual(plain(core.reconcileSleep({ state: 'failed' }, days)), []);
});

test('reconciliation: an entirely empty read cannot prove zero (Apple hides denied reads), so nothing is sent', () => {
  const days = ['2026-11-24', '2026-11-25'];
  assert.deepEqual(plain(core.reconcileMetric('active_mins', { state: 'read', values: new Map() }, days)), []);
  assert.deepEqual(plain(core.reconcileMetric('active_mins', { state: 'read', values: new Map([['2026-11-24', 0]]) }, days)), []);
});

test('reconciliation: a read with data sends every window day, including genuine zeros and corrected/deleted days', () => {
  const days = ['2026-11-23', '2026-11-24', '2026-11-25'];
  const rows = core.reconcileMetric('active_mins', { state: 'read', values: new Map([['2026-11-24', 30]]) }, days);
  assert.deepEqual(plain(rows), [
    { metric_type: 'active_mins', value: 0, recorded_at: '2026-11-23T00:00:00.000Z' },
    { metric_type: 'active_mins', value: 30, recorded_at: '2026-11-24T00:00:00.000Z' },
    { metric_type: 'active_mins', value: 0, recorded_at: '2026-11-25T00:00:00.000Z' },
  ]);
});

test('window: days are listed in the account zone across a month boundary', () => {
  assert.deepEqual(plain(core.dayKeysBetween('Europe/London', at('2026-11-29T12:00:00Z'), at('2026-12-01T12:00:00Z'))), ['2026-11-29', '2026-11-30', '2026-12-01']);
  assert.equal(core.isValidTimeZone('Europe/London'), true);
  assert.equal(core.isValidTimeZone('Not/AZone'), false);
  assert.equal(core.isValidTimeZone(null), false);
});

test('session isolation: a sync started by A is stale after logout, account switch or disconnect', async () => {
  let session = 'user-a';
  const guard = core.createHealthSyncGuard('user-a', async () => session);
  assert.equal(await guard.isCurrent(), true);
  await guard.assertCurrent();
  session = 'user-b';
  await assert.rejects(guard.assertCurrent(), (e) => e.name === 'StaleHealthSyncError', 'B signed in before A finished');
  session = 'user-a';
  assert.equal(await guard.isCurrent(), true);
  core.invalidateHealthSyncs();
  await assert.rejects(guard.assertCurrent(), (e) => e.name === 'StaleHealthSyncError', 'disconnect/logout invalidates in-flight work');
  session = null;
  const later = core.createHealthSyncGuard('user-a', async () => session);
  assert.equal(await later.isCurrent(), false, 'signed out');
});

test('sleep corrections: a read with sleep sends zeros for empty days (clears deleted imports); unprovable reads send nothing', () => {
  const days = ['2026-11-23', '2026-11-24', '2026-11-25'];
  assert.deepEqual(plain(core.reconcileSleep({ state: 'read', values: new Map([['2026-11-24', 7.5]]) }, days)), [
    { date: '2026-11-23', hours: 0 }, { date: '2026-11-24', hours: 7.5 }, { date: '2026-11-25', hours: 0 },
  ]);
  assert.deepEqual(plain(core.reconcileSleep({ state: 'read', values: new Map() }, days)), [], 'Apple: empty cannot prove no sleep');
  assert.deepEqual(plain(core.reconcileSleep({ state: 'read', values: new Map() }, days, true)).map((r) => r.hours), [0, 0, 0], 'Health Connect: confirmed permission');
  assert.deepEqual(plain(core.reconcileSleep({ state: 'failed' }, days, true)), []);
});

test('corrections outside 7 days: a 30-day reconciliation runs at most once a day, and first sync is extended', () => {
  const now = Date.parse('2026-11-25T12:00:00Z');
  assert.equal(core.refreshWindowDays(null, now), 30, 'never extended yet');
  assert.equal(core.refreshWindowDays(now - 60 * 60_000, now), 7, 'extended an hour ago');
  assert.equal(core.refreshWindowDays(now - 24 * 3_600_000, now), 30, 'a day has passed');
  assert.equal(core.refreshWindowDays(now + 60_000, now), 30, 'clock moved backwards: re-run');
  assert.equal(core.refreshWindowDays(Number.NaN, now), 30);
});


test('health window: exact calendar days across spring DST', () => {
  const days = core.healthWindowDays(
    'Europe/London',
    at('2026-03-30T23:30:00Z'),
    7
  );

  assert.deepEqual(plain(days), [
    '2026-03-25',
    '2026-03-26',
    '2026-03-27',
    '2026-03-28',
    '2026-03-29',
    '2026-03-30',
    '2026-03-31'
  ]);
});

test('health window: exact calendar days across autumn DST', () => {
  const days = core.healthWindowDays(
    'Europe/London',
    at('2026-10-26T00:30:00Z'),
    7
  );

  assert.deepEqual(plain(days), [
    '2026-10-20',
    '2026-10-21',
    '2026-10-22',
    '2026-10-23',
    '2026-10-24',
    '2026-10-25',
    '2026-10-26'
  ]);
});

test('health window: thirty days across DST and month boundaries', () => {
  for (const [instant, first, last] of [
    [
      '2026-04-05T12:00:00Z',
      '2026-03-07',
      '2026-04-05'
    ],
    [
      '2026-11-05T12:00:00Z',
      '2026-10-07',
      '2026-11-05'
    ]
  ]) {
    const days = core.healthWindowDays(
      'Europe/London',
      at(instant),
      30
    );

    assert.equal(days.length, 30);
    assert.equal(new Set(days).size, 30);
    assert.equal(days[0], first);
    assert.equal(days[29], last);
  }
});

test('health window: account timezone determines today', () => {
  const now = at('2026-12-04T20:00:00Z');

  assert.deepEqual(
    plain(core.healthWindowDays('Europe/London', now, 1)),
    ['2026-12-04']
  );

  assert.deepEqual(
    plain(core.healthWindowDays('Asia/Karachi', now, 1)),
    ['2026-12-05']
  );

  assert.deepEqual(
    plain(core.healthWindowDays('Asia/Kolkata', now, 1)),
    ['2026-12-05']
  );
});

test('health window: exact account midnight boundary', () => {
  assert.deepEqual(
    plain(core.healthWindowDays(
      'Asia/Kolkata',
      at('2026-12-04T18:29:59Z'),
      1
    )),
    ['2026-12-04']
  );

  assert.deepEqual(
    plain(core.healthWindowDays(
      'Asia/Kolkata',
      at('2026-12-04T18:30:00Z'),
      1
    )),
    ['2026-12-05']
  );
});

test('health window: year rollover and leap day', () => {
  assert.deepEqual(
    plain(core.healthWindowDays(
      'UTC',
      at('2027-01-02T12:00:00Z'),
      4
    )),
    [
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02'
    ]
  );

  assert.deepEqual(
    plain(core.healthWindowDays(
      'UTC',
      at('2028-03-01T12:00:00Z'),
      3
    )),
    ['2028-02-28', '2028-02-29', '2028-03-01']
  );
});

test('health window: invalid window lengths are rejected', () => {
  for (const days of [0, -1, 1.5, 401, NaN, Infinity]) {
    assert.throws(
      () => core.healthWindowDays(
        'Europe/London',
        at('2026-12-04T12:00:00Z'),
        days
      ),
      /Invalid health window length/
    );
  }
});


test('calendar transition: westward change extends Sunday', () => {
  const calendar = {
    timezone: 'Asia/Karachi',
    changes: [{
      at: '2026-11-30T00:00:00Z',
      timezone: 'Europe/London',
      weekStart: '2026-11-30'
    }]
  };

  assert.equal(
    core.scoringHealthBoundary(calendar, '2026-11-29'),
    at('2026-11-28T19:00:00Z')
  );

  assert.equal(
    core.scoringHealthBoundary(calendar, '2026-11-30'),
    at('2026-11-30T00:00:00Z')
  );

  const window = core.scoringHealthWindow(
    calendar,
    at('2026-11-29T22:00:00Z'),
    7
  );

  assert.equal(window.days.at(-1), '2026-11-29');
  assert.equal(window.days.length, 7);
});

test('calendar transition: eastward change shortens Sunday', () => {
  const calendar = {
    timezone: 'Europe/London',
    changes: [{
      at: '2026-11-29T19:00:00Z',
      timezone: 'Asia/Karachi',
      weekStart: '2026-11-30'
    }]
  };

  assert.equal(
    core.scoringHealthBoundary(calendar, '2026-11-30')
      - core.scoringHealthBoundary(calendar, '2026-11-29'),
    19 * 3_600_000
  );

  const window = core.scoringHealthWindow(
    calendar,
    at('2026-11-29T20:00:00Z'),
    7
  );

  assert.equal(window.days.at(-1), '2026-11-30');
  assert.equal(window.days.length, 7);
});

test('calendar transition: workout splits across westward boundary', () => {
  const calendar = {
    timezone: 'Asia/Karachi',
    changes: [{
      at: '2026-11-30T00:00:00Z',
      timezone: 'Europe/London',
      weekStart: '2026-11-30'
    }]
  };

  const start = at('2026-11-29T23:40:00Z');
  const end = at('2026-11-30T00:10:00Z');

  assert.deepEqual(
    plain(core.scoringWorkoutMinutes(
      [[start, end]], calendar, start, end
    )),
    { '2026-11-29': 20, '2026-11-30': 10 }
  );
});

test('calendar transition: workout splits across eastward boundary', () => {
  const calendar = {
    timezone: 'Europe/London',
    changes: [{
      at: '2026-11-29T19:00:00Z',
      timezone: 'Asia/Karachi',
      weekStart: '2026-11-30'
    }]
  };

  const start = at('2026-11-29T18:40:00Z');
  const end = at('2026-11-29T19:10:00Z');

  assert.deepEqual(
    plain(core.scoringWorkoutMinutes(
      [[start, end]], calendar, start, end
    )),
    { '2026-11-29': 20, '2026-11-30': 10 }
  );
});

test('calendar transition: workout intervals are clipped to sync window', () => {
  const calendar = {
    timezone: 'Europe/London',
    changes: []
  };

  assert.deepEqual(
    plain(core.scoringWorkoutMinutes(
      [[
        at('2026-11-29T23:40:00Z'),
        at('2026-11-30T00:40:00Z')
      ]],
      calendar,
      at('2026-11-30T00:00:00Z'),
      at('2026-11-30T00:20:00Z')
    )),
    { '2026-11-30': 20 }
  );
});


test('daily steps: westward transition uses a 29-hour Sunday', async () => {
  const calendar = {
    timezone: 'Asia/Karachi',
    changes: [{
      at: '2026-11-30T00:00:00Z',
      timezone: 'Europe/London',
      weekStart: '2026-11-30'
    }]
  };

  const calls = [];

  const totals = await core.readScoringStepTotals(
    calendar,
    ['2026-11-29', '2026-11-30'],
    at('2026-11-30T12:00:00Z'),
    async (start, end) => {
      calls.push([start.toISOString(), end.toISOString()]);
      return [{ start: start.getTime(), value: 5000 }];
    }
  );

  assert.deepEqual(calls, [
    ['2026-11-28T19:00:00.000Z', '2026-11-30T00:00:00.000Z'],
    ['2026-11-30T00:00:00.000Z', '2026-11-30T12:00:00.000Z']
  ]);

  assert.deepEqual(plain(totals), {
    '2026-11-29': 5000,
    '2026-11-30': 5000
  });
});

test('daily steps: eastward transition uses a 19-hour Sunday', async () => {
  const calendar = {
    timezone: 'Europe/London',
    changes: [{
      at: '2026-11-29T19:00:00Z',
      timezone: 'Asia/Karachi',
      weekStart: '2026-11-30'
    }]
  };

  const calls = [];

  await core.readScoringStepTotals(
    calendar,
    ['2026-11-29', '2026-11-30'],
    at('2026-11-30T12:00:00Z'),
    async (start, end) => {
      calls.push([start.toISOString(), end.toISOString()]);
      return [];
    }
  );

  assert.deepEqual(calls, [
    ['2026-11-29T00:00:00.000Z', '2026-11-29T19:00:00.000Z'],
    ['2026-11-29T19:00:00.000Z', '2026-11-30T12:00:00.000Z']
  ]);
});

test('daily steps: DST days use actual 23 and 25 hour durations', async () => {
  const calendar = {
    timezone: 'Europe/London',
    changes: []
  };

  const durations = [];

  await core.readScoringStepTotals(
    calendar,
    ['2026-03-29', '2026-10-25'],
    at('2026-10-26T12:00:00Z'),
    async (start, end) => {
      durations.push((end.getTime() - start.getTime()) / 3_600_000);
      return [];
    }
  );

  assert.deepEqual(durations, [23, 25]);
});

test('daily steps: boundary buckets are not counted twice', async () => {
  const calendar = {
    timezone: 'UTC',
    changes: []
  };

  const totals = await core.readScoringStepTotals(
    calendar,
    ['2026-11-29', '2026-11-30'],
    at('2026-12-01T00:00:00Z'),
    async (start, end) => [
      { start: start.getTime() - 1, value: 9000 },
      { start: start.getTime(), value: 100 },
      { start: end.getTime() - 1, value: 200 },
      { start: end.getTime(), value: 9000 }
    ]
  );

  assert.deepEqual(plain(totals), {
    '2026-11-29': 300,
    '2026-11-30': 300
  });
});

test('daily steps: failed daily read rejects the entire metric', async () => {
  let calls = 0;

  await assert.rejects(
    core.readScoringStepTotals(
      { timezone: 'UTC', changes: [] },
      ['2026-11-29', '2026-11-30'],
      at('2026-12-01T00:00:00Z'),
      async (start) => {
        calls += 1;

        if (calls === 2) {
          throw new Error('provider read failed');
        }

        return [{ start: start.getTime(), value: 5000 }];
      }
    ),
    /provider read failed/
  );

  assert.equal(calls, 2);
});


test('scoring sleep: overnight stages belong to wake day without awake gaps', () => {
  const calendar = { timezone: 'UTC', changes: [] };

  const intervals = [
    [at('2026-11-29T22:00:00Z'), at('2026-11-30T01:00:00Z')],
    [at('2026-11-30T01:30:00Z'), at('2026-11-30T06:30:00Z')]
  ];

  assert.deepEqual(
    plain(core.scoringSleepHours(
      intervals, calendar,
      at('2026-11-29T00:00:00Z'),
      at('2026-11-30T12:00:00Z')
    )),
    { '2026-11-30': 8 }
  );
});

test('scoring sleep: overlapping device records do not duplicate sleep', () => {
  const calendar = { timezone: 'UTC', changes: [] };

  const intervals = [
    [at('2026-11-29T22:00:00Z'), at('2026-11-30T06:00:00Z')],
    [at('2026-11-29T23:00:00Z'), at('2026-11-30T05:00:00Z')]
  ];

  assert.deepEqual(
    plain(core.scoringSleepHours(
      intervals, calendar,
      at('2026-11-29T00:00:00Z'),
      at('2026-11-30T12:00:00Z')
    )),
    { '2026-11-30': 8 }
  );
});

test('scoring sleep: Android session preserves long awake interruptions', () => {
  const calendar = { timezone: 'UTC', changes: [] };

  const intervals = [
    [at('2026-11-29T21:00:00Z'), at('2026-11-29T23:00:00Z')],
    [at('2026-11-30T02:00:00Z'), at('2026-11-30T07:00:00Z')]
  ];

  const sessions = [
    [at('2026-11-29T21:00:00Z'), at('2026-11-30T07:00:00Z')]
  ];

  assert.deepEqual(
    plain(core.scoringSleepHours(
      intervals, calendar,
      at('2026-11-29T00:00:00Z'),
      at('2026-11-30T12:00:00Z'),
      sessions
    )),
    { '2026-11-30': 7 }
  );
});

test('scoring sleep: separate naps retain their own dates', () => {
  const calendar = { timezone: 'UTC', changes: [] };

  const intervals = [
    [at('2026-11-29T13:00:00Z'), at('2026-11-29T14:00:00Z')],
    [at('2026-11-30T13:00:00Z'), at('2026-11-30T14:30:00Z')]
  ];

  assert.deepEqual(
    plain(core.scoringSleepHours(
      intervals, calendar,
      at('2026-11-29T00:00:00Z'),
      at('2026-11-30T18:00:00Z')
    )),
    { '2026-11-29': 1, '2026-11-30': 1.5 }
  );
});

test('scoring sleep: overnight sleep follows eastward timezone transition', () => {
  const calendar = {
    timezone: 'Europe/London',
    changes: [{
      at: '2026-11-29T19:00:00Z',
      timezone: 'Asia/Karachi',
      weekStart: '2026-11-30'
    }]
  };

  assert.deepEqual(
    plain(core.scoringSleepHours(
      [[at('2026-11-29T18:00:00Z'), at('2026-11-30T02:00:00Z')]],
      calendar,
      at('2026-11-29T00:00:00Z'),
      at('2026-11-30T12:00:00Z')
    )),
    { '2026-11-30': 8 }
  );
});

test('scoring sleep: unfinished Android session is excluded', () => {
  const calendar = { timezone: 'UTC', changes: [] };

  const intervals = [
    [at('2026-11-29T22:00:00Z'), at('2026-11-30T03:00:00Z')]
  ];

  const sessions = [
    [at('2026-11-29T22:00:00Z'), at('2026-11-30T07:00:00Z')]
  ];

  assert.throws(
    () => core.scoringSleepHours(
      intervals, calendar,
      at('2026-11-29T00:00:00Z'),
      at('2026-11-30T04:00:00Z'),
      sessions
    ),
    /health_sleep_session_incomplete/
  );
});


test('calendar transition: skipped Sunday is excluded from reconciliation', () => {
  const calendar = {
    timezone: 'Etc/GMT+12',
    changes: [{
      at: '2026-11-29T10:00:00Z',
      timezone: 'Pacific/Kiritimati',
      weekStart: '2026-11-30'
    }]
  };

  assert.equal(
    core.scoringHealthBoundary(calendar, '2026-11-29'),
    core.scoringHealthBoundary(calendar, '2026-11-30')
  );

  const window = core.scoringHealthWindow(
    calendar,
    at('2026-11-30T00:00:00Z'),
    3
  );

  assert.deepEqual(
    Array.from(window.days),
    ['2026-11-28', '2026-11-30']
  );

  const rows = core.reconcileMetric(
    'steps',
    { state: 'read', values: new Map() },
    window.days,
    true
  );

  assert.equal(rows.length, 2);
  assert.ok(rows.every(
    row => !row.recorded_at.startsWith('2026-11-29')
  ));
});

test('scoring sleep: unfinished episode cannot trigger zero reconciliation', () => {
  assert.throws(
    () => core.scoringSleepHours(
      [[at('2026-11-29T22:00:00Z'), at('2026-11-30T07:00:00Z')]],
      { timezone: 'UTC', changes: [] },
      at('2026-11-29T00:00:00Z'),
      at('2026-11-30T04:00:00Z')
    ),
    /health_sleep_session_incomplete/
  );
});


test('session isolation: invalidation during assertCurrent session lookup rejects stale work', async () => {
  let release;
  const sessionLookup = new Promise(resolve => {
    release = resolve;
  });

  const guard = core.createHealthSyncGuard(
    'user-a',
    () => sessionLookup
  );

  const pending = guard.assertCurrent();

  core.invalidateHealthSyncs();
  release('user-a');

  await assert.rejects(
    pending,
    error => error.name === 'StaleHealthSyncError'
  );
});

test('session isolation: invalidation during isCurrent lookup returns false', async () => {
  let release;
  const sessionLookup = new Promise(resolve => {
    release = resolve;
  });

  const guard = core.createHealthSyncGuard(
    'user-a',
    () => sessionLookup
  );

  const pending = guard.isCurrent();

  core.invalidateHealthSyncs();
  release('user-a');

  assert.equal(await pending, false);

  const freshGuard = core.createHealthSyncGuard(
    'user-a',
    async () => 'user-a'
  );

  assert.equal(await freshGuard.isCurrent(), true);
  assert.equal(await guard.isCurrent(), false);
});
