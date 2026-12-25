import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const source = (path) => readFile(new URL(path, root), 'utf8');

test('canonical score query exposes server baseline status to all score views', async () => {
  const [hook, today, scoreDetail, mind, body, bond] = await Promise.all([
    source('hooks/useDashboard.ts'),
    source('screens/DashboardScreen.tsx'),
    source('components/dashboard/ScoreDetailSheet.tsx'),
    source('screens/MindScreen.tsx'),
    source('screens/FitnessScreen.tsx'),
    source('screens/BondScreen.tsx'),
  ]);

  assert.match(hook, /recommended_action,baseline_available/);
  assert.match(hook, /baselineAvailable: scoresResult\.data\?\.baseline_available === true/);
  assert.match(today, /baselineBuilding=\{!data\.scoreError && !data\.baselineAvailable\}/);
  assert.match(scoreDetail, /baselineBuilding=\{baselineBuilding\}/);
  for (const screen of [mind, body, bond]) assert.match(screen, /<DashboardSectionHeading[^>]*data=\{data\}/);
  const heading = await source('components/dashboard/DashboardSectionHeading.tsx');
  assert.ok(heading.includes('baselineBuilding={Boolean(data && !data.scoreError && !data.baselineAvailable)}'));
});

// Client-approved 2026-11-23: valid scores show from day one; only week-on-week
// trends (and the comparison-based warning) wait for the server baseline.
test('baseline state shows valid scores from day one and hides only trends', async () => {
  const [card, pillarRow, bondCard] = await Promise.all([
    // Rings stage 1: TodayScoreRings replaced DadScoreCard on Today and in Score details.
    source('components/dashboard/TodayScoreRings.tsx'),
    source('components/dashboard/PillarScoreRow.tsx'),
    source('components/bond/BondScoreCard.tsx'),
  ]);

  for (const component of [card, pillarRow, bondCard]) {
    assert.ok(component.includes('Building first 7 day trend'));
    assert.match(component, /baselineBuilding/);
    assert.doesNotMatch(component, /baselineBuilding \? <Text[^>]*>·<\/Text>/, 'no placeholder dot replaces a valid score');
    assert.doesNotMatch(component, /score \?\? 0/, 'a missing score is never displayed as 0');
  }
  assert.match(card, /scoreUnavailable \? 'Unavailable'\s*: score \?\? \(isDailyHealthV5\(scoreModelVersion\) \? 'Building your score' : 'Not scored yet'\)/);
  // Rings sizes clamp to the window instead of the old fixed 108/120 card sizes.
  assert.ok(card.includes('ringSize = Math.round(Math.min(244, Math.max(164, width * 0.54)))'));
  assert.ok(card.includes('compactSize = Math.round(Math.min(156, Math.max(124, width * 0.35)))'));
  assert.match(card, /adjustsFontSizeToFit/);
  assert.match(card, /!baselineBuilding && !scoreUnavailable && item\.value !== null\s+&& item\.trend != null/);
  assert.match(card, /!baselineBuilding && !scoreUnavailable && item\.warning/);
  assert.match(card, /if \(!scoreUnavailable\) items\.forEach\(\(item\) => \{ values\[pillarKey\(item\.label\)\] = item\.value; \}\)/);
  assert.match(card, /formatScoreTrend\(item\.trend\)/);
  assert.match(pillarRow, /scoreUnavailable \|\| value === null \? \([\s\S]*?—<\/Text>/);
  assert.match(pillarRow, /:\s*`\$\{value\}%`\}/);
  assert.match(pillarRow, /!scoreUnavailable && value !== null && baselineBuilding/);
  assert.match(pillarRow, /!scoreUnavailable && value !== null && !baselineBuilding/);
  assert.match(bondCard, /scoreUnavailable \|\| value === null \? '—' : value/);
  assert.match(bondCard, /!scoreUnavailable && !baselineBuilding/);
});

test('score errors retain error state instead of becoming baseline state', async () => {
  const [today, card] = await Promise.all([
    source('screens/DashboardScreen.tsx'),
    source('components/dashboard/TodayScoreRings.tsx'),
  ]);

  assert.match(today, /baselineBuilding=\{!data\.scoreError && !data\.baselineAvailable\}/);
  assert.match(card, /const status = scoreUnavailable \? \([\s\S]*Dad Health Score unavailable[\s\S]*\) : baselineBuilding \?/);
});

test('migration adds only availability logic and preserves Change 07 trend guard', async () => {
  const migration = await source('../dadHealth/supabase/migrations/20261013100000_score_baseline_availability.sql');
  const schema = await source('../dadHealth/supabase/schema.sql');
  const types = await source('../dadHealth/src/types/database.ts');

  assert.match(migration, /create or replace function public\.is_dad_score_baseline_available/);
  assert.match(migration, /extract\(isodow from p_created_at\) = 1 then 0 else 7 end/);
  assert.match(migration, /current_week\.week_start > score_config\.effective_week_start/);
  assert.match(migration, /as baseline_available/);
  assert.match(schema, /public\.is_dad_score_baseline_available\([\s\S]*?\) as baseline_available/);
  assert.match(types, /baseline_available: boolean/);
  assert.doesNotMatch(migration, /update public\.(activity_logs|mood_logs|workout_sessions|bond_logs)/);
});
