import { supabase } from './supabase';
import { healthTransport } from './healthTransport';
import { checkInDate, type CheckInCalendar } from './checkInCalendar';
import { shiftDateKey } from './manualActivities';

export type WeightSource =
  | 'manual'
  | 'apple_health'
  | 'health_connect';

export type WeightLog = {
  id: string;
  user_id: string;
  weight_kg: number;
  logged_at: string;
  source: WeightSource;
  revision: number;
};

export const WEIGHT_TREND_LIMIT = 100;

export async function readRecentWeights(
  userId: string,
  since?: string,
): Promise<WeightLog[]> {
  const query = supabase
    .from('weight_logs')
    .select('id,user_id,weight_kg,logged_at,source,revision')
    .eq('user_id', userId)
    .is('deleted_at', null);

  if (since) query.gte('logged_at', since).lte('logged_at', new Date().toISOString());
  const { data, error } = await query
    .order('logged_at', { ascending: false })
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(since ? WEIGHT_TREND_LIMIT + 1 : 2);

  if (error) throw error;

  return data ?? [];
}

export async function readLatestWeight(
  userId: string,
): Promise<WeightLog | null> {
  const { data, error } = await supabase
    .from('weight_logs')
    .select('id,user_id,weight_kg,logged_at,source,revision')
    .eq('user_id', userId)
    .is('deleted_at', null)
    .order('logged_at', { ascending: false })
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;

  return data ?? null;
}

export async function createWeightLog(
  userId: string,
  id: string,
  weightKg: number,
  loggedAt: string,
): Promise<WeightLog> {
  const { client, guard } = await healthTransport(userId);

  const { data, error } = await client.rpc(
    'create_weight_log',
    {
      p_id: id,
      p_weight_kg: weightKg,
      p_logged_at: loggedAt,
    },
  );

  if (error) throw error;
  await guard.assertCurrent();
  const entry = Array.isArray(data) ? data[0] : data;

  if (!entry || entry.id !== id || entry.user_id !== userId
      || entry.source !== 'manual') {
    throw new Error('weight_save_unconfirmed');
  }

  return entry;
}

export async function updateWeightLog(
  userId: string,
  id: string,
  revision: number,
  weightKg: number,
  loggedAt: string,
): Promise<WeightLog> {
  const { client, guard } = await healthTransport(userId);

  const { data, error } = await client.rpc(
    'update_weight_log',
    {
      p_id: id,
      p_expected_revision: revision,
      p_weight_kg: weightKg,
      p_logged_at: loggedAt,
    },
  );

  if (error) throw error;
  await guard.assertCurrent();
  const entry = Array.isArray(data) ? data[0] : data;

  if (!entry || entry.id !== id || entry.user_id !== userId
      || entry.source !== 'manual') {
    throw new Error('weight_update_unconfirmed');
  }

  return entry;
}

export async function deleteWeightLog(
  userId: string,
  id: string,
  revision: number,
): Promise<void> {
  const { client, guard } = await healthTransport(userId);

  const { data, error } = await client.rpc(
    'delete_weight_log',
    {
      p_id: id,
      p_expected_revision: revision,
    },
  );

  if (error) throw error;
  await guard.assertCurrent();
  if (data !== true) {
    throw new Error('weight_delete_unconfirmed');
  }
}

export function parseWeightKg(value: string): number | null {
  const text = value.trim().replace(',', '.');

  if (!/^[0-9]+(?:[.][0-9]+)?$/.test(text)) return null;

  const weight = Number(text);

  return Number.isFinite(weight) && weight > 0
    ? weight
    : null;
}

export function weightTimestampForDate(
  calendar: CheckInCalendar,
  date: string,
  now = new Date(),
): string {
  const today = checkInDate(calendar, now);

  if (!today || date < shiftDateKey(today, -7) || date > today) {
    throw new Error('invalid_weight_date');
  }

  if (date === today) return now.toISOString();

  const noon = Date.parse(`${date}T12:00:00.000Z`);

  if (
    !Number.isFinite(noon)
    || new Date(noon).toISOString().slice(0, 10) !== date
  ) {
    throw new Error('invalid_weight_date');
  }

  // Find an instant belonging to the selected account date.
  // Prefer noon UTC, then nearby hours for other account zones.
  for (let offset = 0; offset <= 24; offset += 1) {
    for (const direction of [1, -1]) {
      const candidate = new Date(
        noon + offset * direction * 3600000
      );

      if (
        candidate.getTime() <= now.getTime()
        && checkInDate(calendar, candidate) === date
      ) {
        return candidate.toISOString();
      }
    }
  }

  throw new Error('weight_date_unavailable');
}
