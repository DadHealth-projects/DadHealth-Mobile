import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('Fitness uses the selected workout name, move count, duration and equipment', async () => {
  const source = await readFile(new URL('screens/FitnessScreen.tsx', root), 'utf8');

  assert.match(source, /const workoutName = selectedWorkout\?\.title\.trim\(\)[\s\S]*?assignmentKnown \? 'No featured workout this week' : 'Your workout this week'/);
  assert.match(source, /No workout has been assigned yet\. Check back after Admin schedules this week’s workout\./);
  assert.match(source, /const workoutMeta = selectedWorkout[\s\S]*?\$\{selectedWorkout\.duration_mins\} min/);
  assert.match(source, /const workoutMeta = selectedWorkout[\s\S]*?EQUIPMENT_LABEL\[selectedWorkout\.equipment\]/);
  assert.match(source, /EQUIPMENT_LABEL\[selectedWorkout\.equipment\]/);
  // 6734007 aligned the meta line to white body text.
  assert.match(source, /title=\{workoutName\}\s*description=\{selectedWorkout\s*\? workoutMeta\s*: fitnessLibrary\.assignmentKnown/);
  assert.doesNotMatch(source, /sub=\{workoutMeta\}/);
  assert.match(source, /\{workoutName\}/);
  assert.match(source, /\?\s*workoutMeta/);
  assert.doesNotMatch(source, /workout \+ meal planner hub/i);
});

test('Fitness calorie calculator teaser keeps its supporting copy above the action', async () => {
  const source = await readFile(new URL('screens/FitnessScreen.tsx', root), 'utf8');
  const teaser = source.match(/eyebrow="Calorie calculator"[\s\S]*?actionLabel="Calculate daily calories"/)?.[0];

  assert.ok(teaser);
  assert.match(teaser, /Know your number/);
  assert.match(teaser, /Find the daily calories your body needs to perform, recover and feel like yourself\./);
  assert.match(teaser, /description=[\s\S]*actionLabel="Calculate daily calories"/);
  assert.doesNotMatch(teaser, /<View className="flex-1">/);
});

test('Fitness move counts use correct singular and plural copy', async () => {
  const [fitness, activeWorkout] = await Promise.all([
    readFile(new URL('screens/FitnessScreen.tsx', root), 'utf8'),
    readFile(new URL('components/fitness/ActiveWorkout.tsx', root), 'utf8'),
  ]);

  for (const source of [fitness, activeWorkout]) {
    assert.match(source, /count === 1 \? 'move' : 'moves'/);
  }
  assert.doesNotMatch(fitness, /\$\{moveCount\} moves/);
  assert.doesNotMatch(activeWorkout, /\$\{moves\.length\} moves/);
});

test('successful workout log confirmation waits for acknowledgement and errors never show as success', async () => {
  const source = await readFile(new URL('components/fitness/ActiveWorkout.tsx', root), 'utf8');

  assert.match(source, /messageTone === 'success' \? message : null/);
  assert.match(source, /!isOffline && messageTone === 'error' \? message : null/);
  assert.match(source, /onDismissed=\{\(\) => setMessage\(null\)\}/);
  assert.doesNotMatch(source, /setTimeout\(\(\) => setMessage/);
});

test('Fitness replaces missing-data zeros with useful onboarding prompts', async () => {
  const [fitness, summary] = await Promise.all([
    readFile(new URL('screens/FitnessScreen.tsx', root), 'utf8'),
    readFile(new URL('hooks/useFitnessSummary.ts', root), 'utf8'),
  ]);

  for (const prompt of ['Start one', 'Log steps', 'Get moving']) {
    assert.match(fitness, new RegExp(prompt));
  }
  assert.doesNotMatch(fitness, /label: 'WEIGHT'/);
  assert.match(summary, /stepsDisplay: null/);
  assert.match(summary, /activeDisplay: null/);
  assert.ok(summary.includes('stepsDisplay: steps != null ? Number(steps).toLocaleString() : null'));
  assert.ok(summary.includes('activeDisplay: activeMinutes != null ? `${Math.round(Number(activeMinutes))} min` : null'));
  assert.doesNotMatch(summary, /stepsDisplay: '0'/);
  assert.doesNotMatch(summary, /activeDisplay: '0 min'/);
});

test('Workout Library opens as a modal and sends the selected workout ID to the existing session', async () => {
  const source = await readFile(new URL('screens/FitnessScreen.tsx', root), 'utf8');

  assert.match(source, /accessibilityLabel="Open Workout Library"/);
  assert.match(source, /<Modal[\s\S]*?visible=\{workoutLibraryOpen\}/);
  assert.match(source, /accessibilityLabel="Close Workout Library"/);
  assert.match(source, /navigation\.navigate\('ActiveWorkout', \{ workoutId: workout\.id \}\)/);
  assert.match(source, /const availableWorkouts = useMemo\([\s\S]*?workoutLibraryAccess === true[\s\S]*?weeklyWorkoutAccess/);
  assert.doesNotMatch(source, /SectionHeader title="Workout library"/);
});
