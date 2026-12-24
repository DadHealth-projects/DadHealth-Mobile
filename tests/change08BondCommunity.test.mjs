import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('Bond retains its five tools and excludes the retired shared calendar', async () => {
  const source = await read('screens/BondScreen.tsx');
  assert.match(source, /<PresentDadMode/);
  assert.match(source, /navigate\('DadDaysSearch'\)/);
  assert.match(source, /navigate\('CookTogether'\)/);
  assert.match(source, /<ManualActivitySection pillar="bond"/);
  // Calendar retired under the pre-launch tidy-up brief.
  assert.doesNotMatch(source, /navigate\('SharedCalendar'\)/);
  assert.match(source, /navigate\('MilestoneTracker'\)/);
  assert.doesNotMatch(source, /actionLabel="Open co-parenting calendar"/);
  assert.match(source, /actionLabel="Open milestone tracker"/);
  const action = await read('components/body/BodyActionCard.tsx');
  assert.ok(action.includes('accessibilityLabel={onPress ? [eyebrow, title, description, actionLabel]'));
  for (const removed of ['Dad date ideas', 'Conversation starters', 'familyActivityPlans']) {
    assert.equal(source.toLowerCase().includes(removed.toLowerCase()), false, `${removed} should not appear in BondScreen`);
  }
});

test('Present Dad content keeps first-use, timer, completion, and honest Focus behavior', async () => {
  const [ui, hook, migration, dispatch] = await Promise.all([
    read('components/bond/PresentDadMode.tsx'),
    read('hooks/usePresentDadMode.ts'),
    read('../dadHealth/supabase/migrations/20260928150000_change08_present_dad_and_circle_descriptions.sql'),
    read('../dadHealth/src/app/api/notifications/dispatch/route.ts'),
  ]);
  assert.match(ui, /60 minutes\. Phone down\. Just you and them\./);
  assert.match(ui, /rings \? 'gap-sm rounded-\[24px\] bg-lime p-\[20px\] active:opacity-85' : 'gap-sm border-b border-border pb-lg active:opacity-75'/);
  assert.doesNotMatch(ui, /rounded-button border border-lime\/25 bg-card px-md py-lg/);
  assert.match(ui, /useSafeAreaInsets/);
  assert.match(ui, /edges=\{\['left', 'right', 'bottom'\]\}/);
  assert.match(ui, /contentContainerStyle=\{\{ paddingTop: Math\.max\(insets\.top, 0\) \+ 24 \}\}/);
  assert.match(ui, /sessionActive \? 'Resume session'/);
  assert.match(ui, /Your session is in progress\. Tap to return to the countdown\./);
  assert.match(ui, /accessibilityLabel=\{sessionActive \? 'Back to Bond; session continues' : 'Back to Bond'\}/);
  assert.match(ui, /<Feather name="chevron-left"/);
  assert.doesNotMatch(ui, /<Feather name="x"/);
  assert.match(ui, /intro_seen_at/);
  const openStart = ui.indexOf('const open = useCallback');
  const openEnd = ui.indexOf('\n  }, [mode.refresh', openStart);
  assert.ok(openStart >= 0 && openEnd > openStart);
  const openHandler = ui.slice(openStart, openEnd);
  // An explicit review (open(true)) shows the intro again even after it was seen.
  assert.match(openHandler, /if \(preference\.data\?\.intro_seen_at && !review\)/);
  assert.doesNotMatch(openHandler, /upsert\(/, 'showing or closing the intro must not persist it');
  const startStart = ui.indexOf('const start = useCallback');
  const startEnd = ui.indexOf('\n  }, [mode.start', startStart);
  assert.ok(startStart >= 0 && startEnd > startStart);
  const startHandler = ui.slice(startStart, startEnd);
  assert.match(startHandler, /const session = await mode\.start\(\);[\s\S]*?if \(session\)[\s\S]*?await persistIntroSeen\(\);[\s\S]*?setPhase\('timer'\)/);
  assert.match(ui, /45 minutes|<= 45/);
  assert.match(ui, /<= 30/);
  assert.match(ui, /<= 15/);
  assert.match(ui, /<= 5/);
  assert.match(ui, /iPhone Focus for you/);
  assert.match(ui, /Platform\.OS === 'android'\s*\? 'Want fewer interruptions\? You can turn on Do Not Disturb from Quick Settings\. Dad Health can’t turn on Do Not Disturb for you\.'/);
  assert.match(ui, /Session complete/);
  assert.match(ui, /View Bond score/);
  assert.match(ui, /onPress=\{\(\) => void viewBondScore\(\)\}/);
  assert.match(ui, /const viewBondScore = useCallback\(async \(\) => \{\s*await dismiss\(\);\s*onViewBondScore\(\);/);
  assert.match(ui, /Text className="font-heading-bold text-lime text-\[11px\] tracking-label uppercase">Done/);
  assert.match(hook, /finish_present_dad_session/);
  assert.match(hook, /acknowledge_present_dad_completion/);
  assert.match(hook, /We could not start Present Dad Mode/);
  assert.match(hook, /We could not save this session yet/);
  assert.match(migration, /completed_duration_seconds integer/);
  assert.match(migration, /p_duration_seconds >= 300/);
  assert.match(migration, /revoke all on public\.present_dad_sessions from public, anon, authenticated/);
  assert.match(dispatch, /\.eq\("status", "active"\)\s*\.lte\("ends_at", nowIso\)/);
  assert.match(dispatch, /update\(\{ status: "completed", completed_at: nowIso \}\)/);
  assert.match(dispatch, /\.gte\(["']completed_duration_seconds["'], 3600\)/); // quote style changed in 60692d3
  const bond = await read('screens/BondScreen.tsx');
  assert.match(bond, /navigation\.navigate\('Tabs', \{\s*screen: 'Home',\s*params: \{ openScoreDetail: true \}/);
  assert.match(bond, /onViewBondScore=\{onViewBondScore\}/);
  assert.match(bond, /onViewReport=\{\(\) => navigation\.navigate\('Tabs', \{ screen: 'Home', params: \{ openWeeklyReport: 'latest' \}/);
  assert.doesNotMatch(bond, /onPress=\{onViewBondScore\}/);
  assert.match(bond, /Log a Bond activity below to start contributing to your score\./);
});

test('Community uses Admin-managed descriptions and the approved subtitle', async () => {
  const [mobile, card, home, official, migrations] = await Promise.all([
    read('screens/CommunityScreen.tsx'),
    read('components/mockup/CircleCard.tsx'),
    read('screens/HomeScreen.tsx'),
    read('../dadHealth/supabase/migrations/20261119130000_community_official_prompts.sql'),
    readdir(new URL('../../dadHealth/supabase/migrations/', import.meta.url)),
  ]);
  const migration = await read(`../dadHealth/supabase/migrations/${migrations.find((name) => name.includes('change08_present_dad_and_circle_descriptions'))}`);
  assert.ok(mobile.includes('subtitle="Find dads going through the same chapter as you."'));
  assert.match(mobile, /select\('id,icon,name,description,members_count,visibility'\)/);
  assert.match(mobile, /description=\{circle\.description\}/);
  assert.match(mobile, /communityCircles\.map\(\(circle\) =>/);
  assert.match(mobile, /navigation\.navigate\('CommunityFeed', \{ circleId \}\)/);
  assert.match(mobile, /title="Live sessions"/);
  const live = mobile.indexOf('title="Live sessions"'), circles = mobile.indexOf('title="Your Dad Circles"');
  assert.ok(live >= 0 && circles >= 0);
  assert.ok(live > circles);
  // 9feefac (circle card readability): bordered card and 14px description text.
  assert.match(card, /\{description \? <Text[^>]*>\{description\}<\/Text> : null\}/);
  assert.ok(card.includes('flex-col rounded-[24px] bg-surface border border-track'));
  assert.match(card, /text-muted-text" style=\{\{ fontSize: 14, lineHeight: 22 \}\}>\{description\}/);
  assert.ok(card.includes('flex-row flex-wrap items-center border-t border-track'));
  assert.match(card, /onOpen\(id\)/);
  assert.match(card, /Joined ✓/);
  assert.doesNotMatch(card, /onToggle|onPress=\{toggle\}/);
  // The member count copy moved into the card ("dad"/"dads", asserted next); the screen passes the count.
  assert.match(mobile, /membersCount=\{circle\.members_count\}/);
  assert.match(card, /\(membersCount \?\? 0\) === 1 \? 'dad' : 'dads'/);
  assert.doesNotMatch(home, /dadsCount|members_count|already improving/);
  assert.match(migration, /add column if not exists description text/);
  assert.match(official, /Every Kind of Dad/);
  for (const source of [mobile, card, official]) assert.doesNotMatch(source, /Teen Dad Club/i);
});

test('Present Dad pgTAP has one plan matching its assertion count', async () => {
  const sql = await read('../dadHealth/supabase/tests/change08_present_dad_test.sql');
  const plans = [...sql.matchAll(/^select plan\((\d+)\);$/gm)];
  const assertions = [...sql.matchAll(/^select\s+(?:lives_ok|is|ok|throws_ok)\(/gm)];
  assert.equal(plans.length, 1);
  assert.equal(Number(plans[0][1]), assertions.length);
  assert.equal(sql.includes('present_dad_session_counts_toward_score(299)'), false);
});

test('Dad Days and Cook Together existing integrations remain wired', async () => {
  const [bond, dadDays, cookHook, sql] = await Promise.all([
    read('screens/BondScreen.tsx'),
    read('screens/subscreens/DadDaysSearchScreen.tsx'),
    read('hooks/useCookTogetherRecipes.ts'),
    read('../dadHealth/supabase/schema.sql'),
  ]);
  assert.match(bond, /navigate\('DadDaysSearch'\)/);
  assert.doesNotMatch(dadDays, /FREE_LIMIT/);
  assert.match(dadDays, /dadDaysAccess === false/);
  assert.match(dadDays, /childAge/);
  assert.match(dadDays, /budget/);
  assert.match(dadDays, /radius/);
  assert.match(cookHook, /supabase\.rpc\('complete_cook_together_recipe'/);
  assert.match(sql, /insert into bond_logs[\s\S]*?'cook_together_recipe'/);
  assert.match(sql, /from public\.bond_logs bl where bl\.user_id = p_user_id/);
  assert.doesNotMatch(sql, /earned_badges[\s\S]{0,250}cook_together_recipe/);
});
