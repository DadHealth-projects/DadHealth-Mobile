import { supabase } from './supabase';
import { getHealthSyncGeneration } from './healthSyncCore';

export type DailyHealthBreakdown = {
  activity_date: string;
  steps: number | null;
  steps_source: string | null;
  sleep_hours: number | null;
  sleep_source: string | null;
  imported_minutes: number | null;
  imported_source: string | null;
  manual_minutes: number;
  workout_minutes: number;
  effective_minutes: number | null;
  movement_points: number;
  sleep_points: number;
  activity_points: number;
  score_model_version?: string | null;
};

function numeric(
  value: unknown,
  maximum = Number.MAX_SAFE_INTEGER
): number {
  if (
    typeof value !== 'number' &&
    (typeof value !== 'string' || value.trim() === '')
  ) {
    throw new Error('invalid_health_breakdown');
  }

  const result = Number(value);

  if (!Number.isFinite(result) || result < 0 || result > maximum) {
    throw new Error('invalid_health_breakdown');
  }

  return result;
}

function nullableNumeric(
  value: unknown,
  maximum = Number.MAX_SAFE_INTEGER
): number | null {
  return value === null ? null : numeric(value, maximum);
}

function source(value: unknown): string | null {
  if (value === null) return null;

  if (typeof value !== 'string' || !value.trim()) {
    throw new Error('invalid_health_breakdown');
  }

  return value;
}

export function parseDailyHealthBreakdown(
  value: unknown
): DailyHealthBreakdown[] {
  if (!Array.isArray(value) || value.length !== 7) {
    throw new Error('invalid_health_breakdown');
  }

  const rows = value.map((item: unknown) => {
    if (!item || typeof item !== 'object') {
      throw new Error('invalid_health_breakdown');
    }

    const row = item as Record<string, unknown>;
    const date = row.activity_date;

    if (
      typeof date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date)
    ) {
      throw new Error('invalid_health_breakdown');
    }

    const parsed = new Date(date + 'T00:00:00Z');

    if (
      !Number.isFinite(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== date
    ) {
      throw new Error('invalid_health_breakdown');
    }

    const imported = nullableNumeric(row.imported_minutes);
    const effective = numeric(row.effective_minutes);
    return {
      activity_date: date,
      steps: nullableNumeric(row.steps),
      steps_source: source(row.steps_source),
      sleep_hours: nullableNumeric(row.sleep_hours, 24),
      sleep_source: source(row.sleep_source),
      imported_minutes: imported,
      imported_source: source(row.imported_source),
      manual_minutes: numeric(row.manual_minutes),
      workout_minutes: numeric(row.workout_minutes),
      // Empty generated days have zero totals. An actual imported reading can be zero.
      effective_minutes: effective === 0 && imported == null ? null : effective,
      movement_points: numeric(row.movement_points, 2),
      sleep_points: numeric(row.sleep_points, 2),
      activity_points: numeric(row.activity_points, 4),
      score_model_version: row.score_model_version === undefined
        ? null
        : source(row.score_model_version),
    };
  });

  if (rows.some(row =>
    row.score_model_version !== rows[0].score_model_version
  )) {
    throw new Error('invalid_health_breakdown');
  }

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];

    if (
      Math.abs(
        row.activity_points -
        row.movement_points -
        row.sleep_points
      ) > 0.000001
    ) {
      throw new Error('invalid_health_breakdown');
    }

    if (i > 0) {
      const previous = Date.parse(rows[i - 1].activity_date);
      const current = Date.parse(row.activity_date);

      if (previous - current !== 86400000) {
        throw new Error('invalid_health_breakdown');
      }
    }
  }

  return rows;
}

export async function getDailyHealthBreakdown(
  userId: string
): Promise<DailyHealthBreakdown[]> {
  const generation = getHealthSyncGeneration();

  const { data: before, error: beforeError } =
    await supabase.auth.getSession();

  if (
    beforeError ||
    before.session?.user.id !== userId ||
    generation !== getHealthSyncGeneration()
  ) {
    throw new Error('health_breakdown_session_changed');
  }

  let { data, error } = await supabase.rpc(
    'get_daily_health_breakdown_v2'
  );

  const missingFunction =
    (error?.code === 'PGRST202' || error?.code === '42883') &&
    error.message.includes('get_daily_health_breakdown_v2');

  if (missingFunction) {
    const { data: current, error: currentError } =
      await supabase.auth.getSession();

    if (
      currentError ||
      current.session?.user.id !== userId ||
      generation !== getHealthSyncGeneration()
    ) {
      throw new Error('health_breakdown_session_changed');
    }

    const legacy = await supabase.rpc(
      'get_daily_health_breakdown'
    );

    data = legacy.data;
    error = legacy.error;
  }

  if (error) throw error;

  const { data: after, error: afterError } =
    await supabase.auth.getSession();

  if (
    afterError ||
    after.session?.user.id !== userId ||
    generation !== getHealthSyncGeneration()
  ) {
    throw new Error('health_breakdown_session_changed');
  }

  return parseDailyHealthBreakdown(data);
}
