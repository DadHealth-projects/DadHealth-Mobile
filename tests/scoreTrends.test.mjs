import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { formatScoreTrend, hasScoreHistory } from '../lib/scoreTrends.js';
import { londonWeekStart, nextLondonMonday, getCurrentWeekDayKeys, toLocalDateKey } from '../lib/calendarWeek.js';

const root = new URL('../', import.meta.url);

test('canonical changes format as positive, negative, and neutral trends', () => {
  assert.deepEqual(formatScoreTrend(3), { arrow: '↑', change: 3 });
  assert.deepEqual(formatScoreTrend(-3), { arrow: '↓', change: 3 });
  assert.deepEqual(formatScoreTrend(0), { arrow: '→', change: 0 });
});

test('missing previous-week change uses a neutral arrow without inventing a value', () => {
  assert.deepEqual(formatScoreTrend(null), { arrow: '→', change: null });
  assert.deepEqual(formatScoreTrend(undefined), { arrow: '→', change: null });
});

test('empty generated weeks are filtered while weeks with any pillar data remain', () => {
  assert.equal(hasScoreHistory({ mind_has_data: false, body_has_data: false, bond_has_data: false }), false);
  assert.equal(hasScoreHistory({ mind_has_data: true, body_has_data: false, bond_has_data: false }), true);
  assert.equal(hasScoreHistory({ mind_has_data: false, body_has_data: true, bond_has_data: false }), true);
  assert.equal(hasScoreHistory({ mind_has_data: false, body_has_data: false, bond_has_data: true }), true);
});

test('Mind and Body weekday graphs share fixed Monday-to-Sunday calendar keys', async () => {
  const read = (path) => readFile(new URL(path, root), 'utf8');
  const [dashboardUtils, dashboardHook, mind, sleepHook, body] = await Promise.all([
    read('lib/dashboard.utils.ts'),
    read('hooks/useDashboard.ts'),
    read('screens/MindScreen.tsx'),
    read('hooks/useProgressSleep.ts'),
    read('screens/FitnessScreen.tsx'),
  ]);

  assert.match(dashboardUtils, /export \{ getCurrentWeekDayKeys, toLocalDateKey \} from '\.\/calendarWeek'/);
  assert.match(mind, /getMoodWeek\(data\?\.moodLogs \?\? \[\], getCurrentWeekDayKeys\(\)\)/);
  assert.match(sleepHook, /const dates = getCurrentWeekDayKeys\(\)/);
  assert.match(dashboardHook, /const currentWeekDayKeys = getCurrentWeekDayKeys\(\)/);
  assert.match(dashboardHook, /\.gte\('performed_at', bodyWeekStart\.toISOString\(\)\)\.lt\('performed_at', bodyWeekEnd\.toISOString\(\)\)/);
  assert.match(dashboardHook, /\.gte\('activity_date', weekStart\)\.lt\('activity_date', toLocalDateKey\(bodyWeekEnd\)\)/);
  assert.match(dashboardHook, /buildBodyWeekSeries\(\s*currentWeekDayKeys/);
  assert.match(body, /labels=\{MOOD_WEEK_LABELS\}/);
  assert.match(body, /values=\{data\?\.bodyWeekSeries \?\? EMPTY_BODY_WEEK\}/);
  assert.doesNotMatch(dashboardHook, /date\.setDate\(date\.getDate\(\) - \(6 - index\)\)/);
});

test('calendar week keys stay Monday through Sunday for Monday, Thursday, and Sunday', () => {
  const expected = ['2026-09-21', '2026-09-22', '2026-09-23', '2026-09-24', '2026-09-25', '2026-09-26', '2026-09-27'];
  assert.deepEqual(getCurrentWeekDayKeys(new Date(2026, 8, 24, 12)), expected); // Thursday
  assert.deepEqual(getCurrentWeekDayKeys(new Date(2026, 8, 21, 12)), expected); // Monday
  assert.deepEqual(getCurrentWeekDayKeys(new Date(2026, 8, 27, 12)), expected); // Sunday

  const valuesByDate = new Map([['2026-09-24', 2]]);
  const values = getCurrentWeekDayKeys(new Date(2026, 8, 24, 12)).map((dayKey) => valuesByDate.get(dayKey) ?? 0);
  assert.deepEqual(values, [0, 0, 0, 2, 0, 0, 0]); // Thursday's value stays under Thursday; future days retain their slots
});

test('check-in date key stays on the user local date near midnight', () => {
  const lateLocalDate = new Date(2026, 9, 12, 23, 30);
  assert.equal(toLocalDateKey(lateLocalDate), '2026-10-12');
  if (lateLocalDate.getTimezoneOffset() > 0) {
    assert.equal(lateLocalDate.toISOString().slice(0, 10), '2026-10-13');
  }
});

test('all score consumers read the canonical pillar fields and share one trend formatter', async () => {
  const read = (path) => readFile(new URL(path, root), 'utf8');
  const [hook, today, card, details, weekly, mind, body, bond, bondCard, history] = await Promise.all([
    read('hooks/useDashboard.ts'),
    read('screens/DashboardScreen.tsx'),
    read('components/dashboard/TodayScoreRings.tsx'),
    read('components/dashboard/ScoreDetailSheet.tsx'),
    read('lib/weeklyReport.ts'),
    read('screens/MindScreen.tsx'),
    read('screens/FitnessScreen.tsx'),
    read('screens/BondScreen.tsx'),
    read('components/bond/BondScoreCard.tsx'),
    read('hooks/useDadScoreHistory.ts'),
  ]);

  assert.match(hook, /mind_score,body_score,bond_score,mind_week_change,body_week_change,bond_week_change/);
  assert.match(today, /const scoreDetailItems = scoreItems/);
  assert.match(card, /formatScoreTrend\(item\.trend\)/);
  // Rings stage 1: Score details renders the shared rings component in its compact (mockup 03) layout.
  assert.match(details, /<TodayScoreRings layout="compact" score=\{score\} scoreUnavailable=\{scoreUnavailable\} baselineBuilding=\{baselineBuilding\} items=\{items\}/);
  assert.match(weekly, /export function formatPillarChange\(change: number \| null\): string/);
  assert.match(weekly, /trend\.change === null \? trend\.arrow : `\$\{trend\.arrow\} \$\{trend\.change\} pts`/);
  assert.match(weekly, /formatScoreTrend\(change\)/);
  assert.match(weekly, /\$\{trend\.change\} pts/);
  assert.match(card, /\$\{trend\.change\} pts/);
  const heading = await read('components/dashboard/DashboardSectionHeading.tsx');
  for (const [name, screen] of Object.entries({ Mind: mind, Body: body, Bond: bond })) {
    const key = name.toLowerCase();
    assert.ok(screen.includes('<DashboardSectionHeading title="' + name + '"'));
    assert.ok(screen.includes('data={data} highlight="' + key + '"'));
    assert.ok(heading.includes(key + '_score: data?.' + key + 'Score ?? null'));
    assert.ok(heading.includes("label: '" + name + "', value: breakdown." + key + ', trend: data?.' + key + 'WeekChange'));
  }
  assert.ok(heading.includes("<TodayScoreRings layout={signedIn ? 'section' : 'hero'} highlight={highlight} score={getDashboardScore(raw, signedIn)}"));
  assert.ok(heading.includes('scoreUnavailable={signedIn && (!data || Boolean(data.scoreError))}'));
  assert.ok(bondCard.includes('${formattedTrend.change} pts'));
  assert.match(history, /mind_has_data: boolean;[\s\S]*body_has_data: boolean;[\s\S]*bond_has_data: boolean/);
  assert.match(history, /fetchProInsight<DadScoreHistoryResponse>\('score-history', undefined, userId\)/);
});

test('UK editorial rollover uses the offset after the clock change', () => {
  for (const [saturday, boundary, monday] of [
    ['2027-03-27', '2027-03-28T23:00:00Z', '2027-03-29'],
    ['2027-10-30', '2027-11-01T00:00:00Z', '2027-11-01'],
  ]) {
    assert.equal(nextLondonMonday(new Date(saturday)), Date.parse(boundary));
    assert.notEqual(londonWeekStart(new Date(Date.parse(boundary) - 1)), monday);
    assert.equal(londonWeekStart(new Date(boundary)), monday);
  }
});
