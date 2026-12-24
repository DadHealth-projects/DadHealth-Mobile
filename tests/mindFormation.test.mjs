import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('Mind puts scores before actions, logging and education', async () => {
  const source = await readFile(new URL('screens/MindScreen.tsx', root), 'utf8');

  const heading = source.indexOf('<DashboardSectionHeading title="Mind"');
  const description = source.indexOf('Opening up about feelings', heading);
  const mindReset = source.indexOf('5-minute Mind Reset');
  const quickFixes = source.indexOf('<MindQuickFixes');
  const mindPlan = source.indexOf('<MindPlanLockedCard');
  const journal = source.indexOf('title="Journal"');
  const therapist = source.indexOf('title="Find a therapist"');
  const community = source.indexOf('title="Community"');
  const mood = source.indexOf('<MoodWeekCard');
  const correlation = source.indexOf('title="Mood correlation"');
  const manual = source.indexOf('<ManualActivitySection');
  const statistics = source.indexOf('<StatTile value="1 in 8"');

  const checkIn = source.indexOf("Today's check-in");
  for (const pos of [heading, description, checkIn, mindReset, journal, mindPlan, quickFixes, therapist, community, mood, correlation, manual, statistics]) assert.ok(pos >= 0);
  assert.ok(heading < description && description < checkIn && checkIn < mindReset);
  assert.ok(mindReset < journal && journal < mindPlan);
  assert.ok(mindReset < mindPlan);
  assert.ok(mindPlan < quickFixes);
  assert.ok(quickFixes < therapist);
  assert.ok(therapist < community);
  assert.ok(community < mood);
  assert.ok(mood < correlation);
  assert.ok(correlation < manual);
  assert.ok(manual < statistics);
});

test('Mind keeps the existing action routes', async () => {
  const source = await readFile(new URL('screens/MindScreen.tsx', root), 'utf8');

  assert.match(source, /5-minute Mind Reset[\s\S]*?navigate\('BreathingSession'\)/);
  assert.ok(source.includes('<MindQuickFixes rings />'));
  assert.match(source, /eyebrow="Private journal"[\s\S]*?navigate\('Journal'\)/);
  assert.match(source, /eyebrow="Talk to someone"[\s\S]*?navigate\('TherapistDirectory'\)/);
  assert.match(source, /eyebrow="I just need to talk"[\s\S]*?navigate\('Tabs', \{ screen: 'Squad' \}\)/);
  assert.doesNotMatch(source, /eyebrow="I just need to talk"[\s\S]*?navigate\('CommunityPostThread'/);
});

test('Mood This Week is available to Free and View Mood Trends remains the Pro entry point', async () => {
  const [source, locks] = await Promise.all([
    readFile(new URL('screens/MindScreen.tsx', root), 'utf8'),
    readFile(new URL('lib/proMoments.ts', root), 'utf8'),
  ]);

  assert.match(source, /trendsAccess === false/);
  assert.match(source, /navigateToProSubscription\(navigation, 'trends'/);
  assert.match(source, /actionLabel={trendsAccess === false \? 'View mood trends' : undefined}/);
  assert.match(await readFile(new URL('components/dashboard/MoodWeekCard.tsx', root), 'utf8'), /maxValue=\{5\}/);
  assert.match(locks, /moodTrends: \{/);
});

test('weekly sleep and mood correlation use Monday-Sunday keys and normalize legacy mood values', async () => {
  const hook = await readFile(new URL('hooks/useProgressSleep.ts', root), 'utf8');
  assert.match(hook, /getCurrentWeekDayKeys\(\)/);
  assert.match(hook, /mood_scale_version/);
  assert.match(hook, /mood_scale_version === 1 \? 0 : 1/);
  assert.match(hook, /fetchProInsight<\{ pattern: string; weekStart: string; weekEnd: string \}>\('mood-correlation'\)/);
  assert.match(hook, /isPro\s*\?/);
});

test('Mood correlation requires verification without a promotional preview', async () => {
  const source = await readFile(new URL('screens/MindScreen.tsx', root), 'utf8');
  assert.match(source, /trendsAccess === true \? \([\s\S]*?sleepInsights\.pattern/);
  assert.match(source, /trendsAccess === false \? \(/);
  assert.match(source, /Mood trend/);
  assert.match(source, /onPress=\{openMoodTrends\}/);
  assert.match(source, /View membership for mood trends/);
  assert.doesNotMatch(source, /ProFeatureLockedCard|Unlock mood trends/);
  assert.match(source, /openMoodTrends = \(\) => navigateToProSubscription\(navigation, 'trends', 'Mood trends', user\?\.id, 'lock'\)/);
  const card = await readFile(new URL('components/ProFeatureLockedCard.tsx', root), 'utf8');
  assert.match(card, /name="crown"/);
  assert.match(card, /label=\{buttonLabel\}[\s\S]*?onPress=\{onUnlock\}/);
});

test('Mind offers the Pro personalised plan without gating the free actions', async () => {
  const [source, locks, therapist] = await Promise.all([
    readFile(new URL('screens/MindScreen.tsx', root), 'utf8'),
    readFile(new URL('lib/proMoments.ts', root), 'utf8'),
    readFile(new URL('screens/subscreens/TherapistDirectoryScreen.tsx', root), 'utf8'),
  ]);

  assert.match(source, /planAccess === false \? \([\s\S]*?<MindPlanLockedCard[\s\S]*?navigateToProSubscription\(navigation, 'mind_plan'/);
  assert.match(locks, /Get a personalised plan/);
  // Free access contract: breathing, journal, therapist directory and crisis.
  assert.doesNotMatch(therapist, /isPro/);
  assert.doesNotMatch(therapist, /ProSubscription/);
});
