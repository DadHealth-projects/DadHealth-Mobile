import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(
  new URL('../lib/importedWorkouts.ts', import.meta.url),
  'utf8'
);

const api = {};
vm.runInNewContext(
  ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText,
  { exports: api, Date }
);

const {
  normaliseWorkout,
  uniqueNativeWorkouts,
  workoutActivityName,
  deduplicateImportedWorkouts,
} = api;

const start = Date.now() - 3_600_000;
const end = start + 1_800_000;

const workout = (id, provider, offset = 0, type = 'Walking') => ({
  ...normaliseWorkout(
    id, type, start + offset, end + offset, 1_800_000
  ),
  provider,
});

test('normalises a valid native workout', () => {
  const row = normaliseWorkout(
    'native-1', 'Walking', start, end, 1_800_000
  );

  assert.equal(row.native_record_id, 'native-1');
  assert.equal(row.activity_type, 'Walking');
  assert.equal(row.duration_seconds, 1800);
  assert.equal(row.started_at, new Date(start).toISOString());
  assert.equal(row.ended_at, new Date(end).toISOString());
});

test('rejects invalid native workout records', () => {
  for (const args of [
    [undefined, 'Walking', start, end, 1000],
    ['', 'Walking', start, end, 1000],
    ['id', '', start, end, 1000],
    ['id', 'Walking', end, start, 1000],
    ['id', 'Walking', start, end, -1000],
    ['id', 'Walking', NaN, end, 1000],
    ['id', 'Walking', start, Date.now() + 600_000, 1000],
  ]) {
    assert.equal(normaliseWorkout(...args), null);
  }
});

test('active duration cannot exceed elapsed duration', () => {
  assert.equal(
    normaliseWorkout('id', 'Walking', start, end, 9_000_000)
      .duration_seconds,
    1800
  );
});

test('native activity names agree across providers', () => {
  assert.equal(workoutActivityName('apple_health', 52), 'Walking');
  assert.equal(workoutActivityName('health_connect', 79), 'Walking');
  assert.equal(workoutActivityName('apple_health', 37), 'Running');
  assert.equal(workoutActivityName('health_connect', 56), 'Running');
  assert.equal(workoutActivityName('apple_health', undefined), 'Workout');
});

test('repeated native IDs retain the latest correction', () => {
  const first = normaliseWorkout(
    'id', 'Walking', start, end, 1_800_000
  );
  const corrected = { ...first, duration_seconds: 1500 };
  const result = uniqueNativeWorkouts([first, corrected]);

  assert.equal(result.length, 1);
  assert.equal(result[0].duration_seconds, 1500);
});

test('duplicate cross-source workouts appear once', () => {
  const rows = [
    workout('apple-1', 'apple_health'),
    workout('android-1', 'health_connect', 15_000),
  ];

  const before = JSON.stringify(rows);
  assert.equal(deduplicateImportedWorkouts(rows).length, 1);
  assert.equal(JSON.stringify(rows), before);
});

test('separate workouts and different activities remain distinct', () => {
  const rows = [
    workout('apple-1', 'apple_health'),
    workout('android-1', 'health_connect', 60_000),
    workout('android-2', 'health_connect', 0, 'Running'),
  ];

  assert.equal(deduplicateImportedWorkouts(rows).length, 3);
});

test('unknown activities are not falsely merged', () => {
  const rows = [
    workout('apple-1', 'apple_health', 0, 'Workout'),
    workout('android-1', 'health_connect', 0, 'Workout'),
  ];

  assert.equal(deduplicateImportedWorkouts(rows).length, 2);
});

test('weekly workout display orders newest first', () => {
  const older = workout('older', 'apple_health');
  const newer = workout('newer', 'apple_health', 600_000);

  const result = deduplicateImportedWorkouts([older, newer]);

  assert.equal(result[0].native_record_id, 'newer');
  assert.equal(result[1].native_record_id, 'older');
});
