import { supabase } from './supabase';

export const MAX_MANUAL_STEPS = 100000;

export type DailySteps = {
  steps: number;
  source: string;
};

function dailyTimestamp(date: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error('invalid_steps_date');
  }

  const timestamp = `${date}T00:00:00.000Z`;
  const parsed = new Date(timestamp);

  if (
    !Number.isFinite(parsed.getTime())
    || parsed.toISOString().slice(0, 10) !== date
  ) {
    throw new Error('invalid_steps_date');
  }

  return timestamp;
}

export async function readDailySteps(
  userId: string,
  date: string,
): Promise<DailySteps | null> {
  const { data, error } = await supabase
    .from('body_metrics')
    .select('value,source')
    .eq('user_id', userId)
    .eq('metric_type', 'steps')
    .eq('recorded_at', dailyTimestamp(date))
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  return {
    steps: Number(data.value),
    source: data.source,
  };
}

export async function saveManualSteps(
  userId: string,
  date: string,
  steps: number,
  recordedAt: string,
): Promise<boolean> {
  dailyTimestamp(date);

  if (
    !Number.isInteger(steps)
    || steps < 0
    || steps > MAX_MANUAL_STEPS
  ) {
    throw new Error('invalid_steps_count');
  }

  const { data, error } = await supabase.rpc(
    'save_manual_steps',
    {
      p_user_id: userId,
      p_date: date,
      p_steps: steps,
      p_recorded_at: recordedAt,
    },
  );

  if (error) throw error;

  return data === true;
}
