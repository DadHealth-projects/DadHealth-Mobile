import { useCallback, useEffect, useRef, useState } from 'react';
import { useNetworkStatus } from '../contexts/NetworkContext';
import { supabase } from '../lib/supabase';
import { subscribeHealthDataChanges } from '../lib/healthDataChanges';
import {
  deduplicateImportedWorkouts,
  type StoredImportedWorkout,
} from '../lib/importedWorkouts';

export function useImportedWorkouts(userId?: string) {
  const { isOffline } = useNetworkStatus();
  const generation = useRef(0);
  const [cache, setCache] = useState<{
    owner: string;
    rows: StoredImportedWorkout[];
  } | null>(null);

  const refresh = useCallback(async () => {
    const request = ++generation.current;
    if (!userId || isOffline) return;

    const { data, error } = await supabase
      .from('imported_workouts')
      .select('provider,native_record_id,activity_type,started_at,ended_at,duration_seconds')
      .eq('user_id', userId)
      .gte('started_at', new Date(Date.now() - 8 * 86400000).toISOString())
      .lte('started_at', new Date().toISOString())
      .order('started_at', { ascending: false });

    if (request !== generation.current || error) return;

    setCache({
      owner: userId,
      rows: deduplicateImportedWorkouts(
        ((data ?? []) as StoredImportedWorkout[]).filter(
          row => londonDateKey(new Date(row.started_at)) >= londonWeekStart(new Date())
        )
      ),
    });
  }, [userId, isOffline]);

  useEffect(() => {
    void refresh();
    return () => { generation.current += 1; };
  }, [refresh]);

  useEffect(() => subscribeHealthDataChanges(owner => {
    if (owner === userId) void refresh();
  }), [userId, refresh]);

  const weekStart = londonWeekStart(new Date());

  return {
    rows: cache && cache.owner === userId
      ? cache.rows.filter(row =>
          londonDateKey(new Date(row.started_at)) >= weekStart
        )
      : null,
    refresh,
  };
}

function londonDateKey(value: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(value);

  const part = (type: string) =>
    parts.find(item => item.type === type)?.value;

  return `${part('year')}-${part('month')}-${part('day')}`;
}

function londonWeekStart(value: Date): string {
  const date = new Date(`${londonDateKey(value)}T00:00:00Z`);
  const offset = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - offset);
  return date.toISOString().slice(0, 10);
}
