import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('Today routes feature access through shared keys and keeps unknown state neutral', async () => {
  const [screen, followUp, streak, weekly] = await Promise.all([
    read('screens/DashboardScreen.tsx'),
    read('components/dashboard/CheckInFollowUp.tsx'),
    read('components/dashboard/StreakCard.tsx'),
    read('components/dashboard/WeeklyReportCard.tsx'),
  ]);
  // fa529f1 / 263ebc7: unknown access shows no Pro badge, and the report card carries no access logic.

  for (const key of ['mind_plan', 'score_insights', 'weekly_report', 'streak_freeze']) {
    assert.match(screen, new RegExp(`can\\('${key}'\\)`));
  }
  assert.doesNotMatch(followUp, /<ProBadge|with Dad Health Pro/);
  assert.match(followUp, /onPress=\{onPlan\}/);
  assert.match(streak, /freezeAccess === false && onUpgrade/);
  assert.match(streak, /freezeAccess === true/);
  assert.doesNotMatch(weekly, /reportAccess|isPro/);
  assert.match(screen, /proTease="Your insights"/);
  assert.match(screen, /proTeaseLocked=\{scoreInsightsAccess === false\}/);
  assert.match(screen, /if \(isReportWeek\(openWeeklyReport\)\)/);
});

test('Body cards use shared access while retaining Free workout and generated workout paths', async () => {
  const [body, ai, meal] = await Promise.all([
    read('screens/FitnessScreen.tsx'),
    read('screens/subscreens/AIWorkoutScreen.tsx'),
    read('screens/subscreens/MealPlannerScreen.tsx'),
  ]);

  for (const key of ['ai_workout', 'meal_planner', 'workout_library', 'trends']) {
    assert.match(body, new RegExp(`can\\('${key}'\\)`));
  }
  assert.match(body, /selectedWorkout\?\.id \? \{ workoutId: selectedWorkout\.id \}/);
  assert.match(body, /generatedWorkout \? \{ workoutId: generatedWorkout\.id \}/);
  assert.match(body, /standalone && aiWorkoutAccess !== false/);
  assert.match(body, /aiWorkoutAccess === true/);
  assert.match(body, /standalone && mealPlannerAccess !== false/);
  assert.match(body, /mealPlannerAccess === true/);
  assert.match(ai, /can\('ai_workout'\)/);
  assert.match(ai, /aiWorkoutAccess === false \?/);
  assert.match(ai, /aiWorkoutAccess !== true/);
  assert.doesNotMatch(ai, /3 free \/ month|free_limit_reached/);
  assert.match(ai, /generateAIWorkout\(session\.access_token/);
  assert.match(meal, /can\('meal_planner'\)/);
  assert.match(meal, /mealPlannerAccess !== true/);
  assert.match(meal, /navigateToProSubscription\(navigation, 'meal_planner'/);
});
