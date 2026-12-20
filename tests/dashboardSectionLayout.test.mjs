import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

async function source(path) {
  return readFile(new URL(path, root), 'utf8');
}
function assertOrder(source, ...elements) {
  let previous = -1;
  for (const element of elements) {
    const position = source.indexOf(element);
    assert.notEqual(position, -1, element);
    assert.ok(position > previous, element);
    previous = position;
  }
}
test('Today keeps its approved score rings and check-in surfaces', async () => {
  const [today, score, checkIn] = await Promise.all([
    source('screens/DashboardScreen.tsx'),
    // Rings stage 1: the client-approved Rings mockups replace the lime score card.
    source('components/dashboard/TodayScoreRings.tsx'),
    source('components/dashboard/DailyCheckInModal.tsx'),
  ]);

  // 07cd0d0 moved the check-in surface from the Today page into the check-in modal;
  // Rings stage 1 renders it as a dark Rings sheet with lime only on the selected answer and primary action.
  assert.ok(checkIn.includes('className="w-full overflow-hidden rounded-[28px] border border-track bg-surface"'));
  assert.equal(checkIn.includes('bg-lime"'), false, 'no full lime check-in surface');
  assert.ok(checkIn.includes("selected ? 'bg-lime' : 'bg-surface-raised'"));
  assert.ok(today.includes('<DailyCheckInModal'));
  assert.ok(score.includes("import ScoreRings, { type RingPillar } from '../ui/ScoreRings';"));
  assert.ok(today.includes('<TodayScoreRings'));
  assert.equal(today.includes('scoreLabel="of 100" flat'), false);
});

test('Body shows the weekly series before activity tiles and retains flat sections', async () => {
  const [body, account] = await Promise.all([
    source('screens/FitnessScreen.tsx'),
    source('components/AccountSheet.tsx'),
  ]);

  assert.equal(body.includes("import Card from '../components/Card'"), false);
  assert.ok(body.includes('function FlatSection'));
  assert.ok(body.includes('border-b border-border pb-lg'));
  assert.equal(body.includes('border-y border-border py-lg'), false);
  assert.ok(body.includes('row.map(stat =>'));
  assert.ok(body.includes('min-h-[96px] items-center justify-center rounded-[16px] bg-surface-raised'));
  assert.equal(body.includes('<Card'), false);
  assert.ok(body.includes('title={workoutName}'));
  assert.ok(body.includes('<DashboardSectionHeading title="Body"'));
  assert.ok(body.includes('const Section = standalone ? FlatSection : Surface;'));
  assert.ok(account.includes("title: 'Body', section: 'FITNESS'"));
  assertOrder(body, 'actionLabel="Start workout"', '<SectionHeader title="This week"', '<MiniBarChart', 'values={data?.bodyWeekSeries', 'Activity overview', '{stat.value}');
  assert.equal(body.includes('workoutSummary'), false);
  assert.ok(body.includes('Your weekly activity will appear here as you complete workouts.'));
  // 6b06a48 replaced the "Active workout" heading with the "Start workout" action.
  assert.ok(body.includes('onPress={selectedWorkout ? (hasUser ? openActiveWorkout : requireAuth) : undefined}'));
});

test('Mind places facts and sleep below the feeling description without duplicating sections', async () => {
  const mind = await source('screens/MindScreen.tsx');

  assert.ok(mind.includes('<StatTile'));
  assert.match(mind, /summary=\{moodSummary\}[\s\S]{0,40}flat/);
  assert.ok(mind.includes("featured ? 'border border-lime/25 bg-lime/5' : 'border border-border bg-card'")); // f6205a2
  assert.ok(mind.includes('gap-md border-b border-border pb-md'));
  assertOrder(mind, '<DashboardSectionHeading title="Mind"', '5-minute Mind Reset', '<MoodWeekCard', '{sleepInsights.pattern}', '<ManualActivitySection', '<StatTile value="1 in 8"');
  assert.equal((mind.match(/<SectionHeader title="Mind facts"/g) ?? []).length, 1);
  // f7aa6af folded the separate sleep section into the mood summary; sleep still appears exactly once.
  assert.equal((mind.match(/\{sleepInsights\.pattern\}/g) ?? []).length, 1);
  assert.equal(mind.includes('<SectionHeader title="Sleep quality this week"'), false);
});

test('Bond highlights its score and offers compact action cards', async () => {
  const bond = await source('screens/BondScreen.tsx');

  assert.match(bond, /<DashboardSectionHeading title="Bond"[^>]*highlight="bond"/);
  assert.equal((bond.match(/<BodyActionCard/g) ?? []).length, 3);
  assert.equal(bond.includes('actionLabel="Open co-parenting calendar"'), false);
  assert.equal(bond.includes('\n          flat'), false);
});

test('Community keeps circle tiles and the conversations entry point', async () => {
  const community = await source('screens/CommunityScreen.tsx');

  assertOrder(community, '<CircleCard', 'accessibilityLabel="Open Community Conversations"');
  assert.ok(community.includes("onOpen={(circleId) => navigation.navigate('CommunityFeed', { circleId })}"));
});
