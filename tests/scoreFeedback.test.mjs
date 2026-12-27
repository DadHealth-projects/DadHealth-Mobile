import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('successful and queued check-ins explain the Mind score connection', async () => {
  // Since 1bd6210 the confirmation lives in the check-in modal; the queued copy was shortened there.
  const source = await readFile(new URL('components/dashboard/DailyCheckInModal.tsx', root), 'utf8');

  assert.match(source, /'Check-in saved for Mind, Body and Bond\.'/);
  assert.match(source, /"Saved on this device\. It will sync when you're back online\."/);
});

test('completed workout feedback explains the Body score connection', async () => {
  const source = await readFile(new URL('components/fitness/ActiveWorkout.tsx', root), 'utf8');

  assert.match(source, /Session logged\. This workout contributes to your Body score\./);
  assert.match(source, /<MessageModal title="Workout" success onDismissed=\{\(\) => setMessage\(null\)\}/);
  assert.doesNotMatch(source, /setTimeout\(\(\) => setMessage/);
});

test('completed Cook Together recipes visibly confirm their Bond result', async () => {
  const [screen, hook] = await Promise.all([
    readFile(new URL('screens/subscreens/CookTogetherScreen.tsx', root), 'utf8'),
    readFile(new URL('hooks/useCookTogetherRecipes.ts', root), 'utf8'),
  ]);

  assert.match(hook, /supabase\.rpc\('complete_cook_together_recipe'/);
  assert.match(screen, /Recipe complete/);
  assert.match(screen, /was logged as \$\{completion\.activeMinutes\} minutes of Bond time/);
  assert.match(screen, /Your Bond score is now \$\{recipeData\.bondScore\}/);
  assert.match(screen, /Cook Together/);
  assert.match(screen, /Kid friendly/);
  assert.match(screen, /Complete & log Bond time/);
  assert.match(screen, /setCompletion\(\{ title: recipe\.title, activeMinutes: recipe\.prep_mins \}\)/);
  assert.match(screen, /<MessageModal title="Recipe complete" success/);
  assert.match(screen, /onDismissed=\{\(\) => \{ setCompletion\(null\); closeRecipe\(\); \}\}/);
  assert.doesNotMatch(screen, /setTimeout\(\(\) => setCompletion/);
  assert.match(screen, /void refreshDashboard\(\)/);
});
