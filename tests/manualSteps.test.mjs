import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(
  new URL(`../${path}`, import.meta.url),
  'utf8'
);

const service = read('lib/manualSteps.ts');
const screen = read('screens/subscreens/ManualStepsScreen.tsx');
const summary = read('hooks/useFitnessSummary.ts');
const fitness = read('screens/FitnessScreen.tsx');
const healthScreen = read('screens/subscreens/DailyHealthDataScreen.tsx');
const navigation = read('navigation/AppNavigator.tsx');

test('manual steps use the owner-scoped correction RPC', () => {
  assert.match(service, /supabase\.rpc\(\s*'save_manual_steps'/);
  assert.match(service, /p_user_id: userId/);
  assert.match(service, /p_date: date/);
  assert.match(service, /p_steps: steps/);
  assert.match(service, /p_recorded_at: recordedAt/);
  assert.match(service, /return data === true/);
  assert.doesNotMatch(service, /\.upsert\(|\.insert\(|\.update\(/);
});

test('daily steps read uses the canonical daily timestamp', () => {
  assert.match(service, /T00:00:00\.000Z/);
  assert.match(service, /\.eq\('user_id', userId\)/);
  assert.match(service, /\.eq\('metric_type', 'steps'\)/);
  assert.match(service, /\.eq\('recorded_at', dailyTimestamp\(date\)\)/);
  assert.match(service, /\.maybeSingle\(\)/);
});

test('manual steps support zero and reject invalid counts', () => {
  assert.match(service, /MAX_MANUAL_STEPS = 100000/);
  assert.match(service, /!Number\.isInteger\(steps\)/);
  assert.match(service, /steps < 0/);
  assert.match(service, /steps > MAX_MANUAL_STEPS/);
  assert.match(screen, /steps < 0/);
});

test('steps form uses the account calendar and bounded dates', () => {
  assert.match(screen, /supabase\.rpc\('get_scoring_calendar'\)/);
  assert.match(screen, /checkInDate\(/);
  assert.match(screen, /parseCheckInCalendar\(result\.data\)/);
  assert.match(screen, /shiftDateKey\(today, -7\)/);
  assert.match(screen, /maximumDate=\{dateKeyToPickerDate\(today\)\}/);
});

test('steps form protects against duplicate and stale submissions', () => {
  assert.match(screen, /saveLock\.current/);
  assert.match(screen, /loadedDate !== date/);
  assert.match(screen, /if \(!saved\)/);
  assert.match(screen, /A newer correction already exists/);
  assert.match(screen, /key=\{user\?\.id \?\? 'guest'\}/);
  assert.match(screen, /notifyManualActivityChanged\(\)/);
  assert.match(screen, /refreshDashboardForUser\(userId\)/);
});

test('Body steps display is scoped to the account and date', () => {
  assert.match(summary, /metric\.recorded_at\.slice\(0, 10\) === accountDate/);
  assert.match(summary, /loadedContext\?\.userId !== userId/);
  assert.match(summary, /loadedContext\?\.accountDate !== accountDate/);
  assert.match(summary, /stepsDisplay: null/);
  assert.match(fitness, /checkInDate\(data\?\.checkInCalendar\)/);
  assert.match(fitness, /STEPS TODAY/);
});

test('manual steps screen is registered and accessible inside Daily Health Data', () => {
  assert.match(navigation, /ManualSteps: undefined/);
  assert.match(navigation, /name="ManualSteps"/);
  assert.match(navigation, /component=\{ManualStepsScreen\}/);
  assert.match(healthScreen, /navigation\.navigate\('ManualSteps'\)/);
  assert.doesNotMatch(fitness, /navigation\.navigate\('ManualSteps'\)/);
  assert.match(healthScreen, /Log \/ Edit Steps/);
});
