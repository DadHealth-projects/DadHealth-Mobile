export { getCurrentWeekDayKeys, toLocalDateKey } from './calendarWeek';

/**
 * Port of `dadHealth/src/lib/dashboard.utils.ts`.
 *
 * The web dashboard and the mobile dashboard must produce identical numbers and
 * identical wording, so the maths lives in one place per platform and is copied
 * literally rather than re-derived.
 */

export type DashboardScoreSource = {
  total_score?: number | string | null;
  mind_score?: number | null;
  body_score?: number | null;
  bond_score?: number | null;
};

export type MoodLog = {
  date: string;
  mood_value: number;
};

/** Legacy views omit participation flags. Only explicit absence hides a recorded value. */
export function availableScores<T extends Record<string, unknown>>(row: T) {
  const empty = row.mind_has_data === false && row.body_has_data === false && row.bond_has_data === false;
  const incomplete = row.total_score === null &&
    (row.mind_has_data === false || row.body_has_data === false || row.bond_has_data === false);
  return {
    ...row,
    mind_score: row.mind_has_data === false ? null : row.mind_score,
    body_score: row.body_has_data === false ? null : row.body_score,
    bond_score: row.bond_has_data === false ? null : row.bond_score,
    total_score: empty ? null : row.total_score,
    recommended_action: incomplete && row.recommended_action !== 'checkin' ? null : row.recommended_action,
    weakest_pillar: incomplete || empty ||
      (row.weakest_pillar === 'mind' && row.mind_has_data === false) ||
      (row.weakest_pillar === 'body' && row.body_has_data === false) ||
      (row.weakest_pillar === 'bond' && row.bond_has_data === false)
      ? null : row.weakest_pillar,
  };
}

export function getDashboardScore(
  dashboard: DashboardScoreSource | null | undefined,
  hasUser: boolean,
): number | null {
  if (!hasUser) return null;
  const total = typeof dashboard?.total_score === 'string'
    ? Number(dashboard.total_score)
    : dashboard?.total_score;
  return typeof total === 'number' && Number.isFinite(total) ? Math.round(total) : null;
}

export function getScoreBreakdown(
  dashboard: DashboardScoreSource | null | undefined,
  hasUser: boolean,
): { mind: number | null; body: number | null; bond: number | null } {
  if (!hasUser || !dashboard) return { mind: null, body: null, bond: null };
  const clamp = (value: unknown) =>
    typeof value === 'number'
      ? Math.min(100, Math.max(0, Math.round(value)))
      : null;
  return {
    mind: clamp(dashboard.mind_score),
    body: clamp(dashboard.body_score),
    bond: clamp(dashboard.bond_score),
  };
}

/**
 * The mood chart is a calendar week, Monday through Sunday. Its labels are
 * fixed in that order, so the data keys must use the same order rather than a
 * trailing seven-day window. Local date parts also keep a check-in on the
 * weekday the dad sees on their device.
 */
export function getMoodWeek(moodLogs: MoodLog[], dayKeys: string[]): number[] {
  const moodMap = new Map(moodLogs.map((log) => [log.date, log.mood_value]));
  return dayKeys.map((key) => moodMap.get(key) ?? 0);
}

/** Approved 1–5 mood labels; mood values are not presented as fractional scores. */
export function getMoodSummary(
  moodWeek: number[],
  hasUser: boolean,
): { label: string; scoreText: string } {
  if (!hasUser || moodWeek.length === 0) return { label: '0', scoreText: '' };
  const recorded = moodWeek.filter((value) => value > 0);
  if (recorded.length === 0) return { label: '0', scoreText: '' };
  const average = recorded.reduce((sum, value) => sum + value, 0) / recorded.length;
  const label = average >= 4.5 ? 'Fired up' : average >= 3.5 ? 'Great' : average >= 2.5 ? 'Good' : average >= 1.5 ? 'Okay' : 'Stressed';
  return { label, scoreText: '' };
}

/** Web weekday labels for the mood chart. */
export const MOOD_WEEK_LABELS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

export type ReportStats = { workouts?: number; journal?: number; dadDates?: number };

/** Port of web `getReportStatsList` — `0` for anything missing. */
export function getReportStatsList(
  reportStats: ReportStats | null | undefined,
): ReadonlyArray<readonly [string, string]> {
  if (!reportStats) {
    return [['0', 'Workouts'], ['0', 'Journal'], ['0', 'Dad dates']] as const;
  }
  return [
    [String(reportStats.workouts ?? 0), 'Workouts'],
    [String(reportStats.journal ?? 0), 'Journal'],
    [String(reportStats.dadDates ?? 0), 'Dad dates'],
  ] as const;
}
