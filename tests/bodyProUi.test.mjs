import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const screen = await readFile(new URL('../screens/FitnessScreen.tsx', import.meta.url), 'utf8');
const card = await readFile(new URL('../components/body/BodyProLockedCard.tsx', import.meta.url), 'utf8');
const library = await readFile(new URL('../hooks/useFitnessLibrary.ts', import.meta.url), 'utf8');

test('Body actions require verified access without tier badges', () => {
  assert.match(screen, /aiWorkoutAccess === true \?/);
  assert.match(screen, /standalone && aiWorkoutAccess !== false/);
  assert.match(screen, /mealPlannerAccess === true \?/);
  assert.match(screen, /standalone && mealPlannerAccess !== false/);
  assert.doesNotMatch(screen, /ProBadge|BodyProLockedCard/);
  assert.doesNotMatch(screen, /Unlimited|3 free \/ month/);
});

test('legacy preview remains isolated from the Body screen', async () => {
  const shared = await readFile(new URL('../components/ProFeatureLockedCard.tsx', import.meta.url), 'utf8');

  assert.match(card, /<ProFeatureLockedCard/);
  assert.match(card, /preview=\{preview\}/);
  assert.match(card, /previewLabel=\{previewLabel\}/);
  assert.match(card, /buttonLabel=\{buttonLabel\}/);
  assert.match(card, /onUnlock=\{onUnlock\}/);

  assert.match(shared, /<Image[\s\S]*?source=\{preview\}/);
  assert.match(shared, /name="crown"/);
  assert.match(shared, /accessibilityLabel=\{previewLabel/);
  assert.match(shared, /<Button[\s\S]*?label=\{buttonLabel\}[\s\S]*?onPress=\{onUnlock\}/);

  assert.doesNotMatch(screen, /blurred-preview|Unlock|previewKind/);
  assert.match(screen, /View membership/);
});

test('standalone Body keeps sign-in for both protected actions', () => {
  assert.match(screen, /const aiWorkoutAccess = hasUser \? entitlement\.can\('ai_workout'\) : null/);
  assert.match(screen, /const mealPlannerAccess = hasUser \? entitlement\.can\('meal_planner'\) : null/);
  assert.equal((screen.match(/!hasUser \? \(\s*<LimeButton label="Sign in" onPress=\{requireAuth\}/g) ?? []).length, 2);
  assert.doesNotMatch(screen, /trackLockView|previewLabel/);
  assert.match(card, /trackLockView\?: boolean/);
});

test('existing workouts remain in the library for Free and Pro users', () => {
  assert.match(library, /workouts: \[\.\.\.generatedWorkouts, \.\.\.adminWorkouts\]/);
});
