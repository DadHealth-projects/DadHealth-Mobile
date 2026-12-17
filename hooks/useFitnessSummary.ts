import { useCallback, useEffect, useRef, useState } from 'react';

import { useNetworkStatus } from '../contexts/NetworkContext';
import { subscribeManualActivityChanges } from '../lib/manualActivities';
import { latestBodyActivityDate } from '../lib/bodyActivityWeek';
import { supabase } from '../lib/supabase';
import { subscribeHealthDataChanges } from '../lib/healthDataChanges';
import {
  deduplicateImportedWorkouts,
  type StoredImportedWorkout,
} from '../lib/importedWorkouts';

type FitnessSummary = {
  latestLoggedDate: string | null;
  monthWorkouts: number;
  importedWorkouts: StoredImportedWorkout[] | null;
  weightDisplay: string | null;
  stepsDisplay: string | null;
  activeDisplay: string | null;
};

type WorkoutRow = { performed_at: string };
type MetricRow = { metric_type: string; value: number; recorded_at: string; source?: string | null };
type ManualBodyActivityRow = { activity_date: string };

const EMPTY_SUMMARY: FitnessSummary = {
  latestLoggedDate: null,
  monthWorkouts: 0,
  importedWorkouts: null,
  weightDisplay: null,
  stepsDisplay: null,
  activeDisplay: null,
};

export function useFitnessSummary(
  userId?: string,
  accountDate?: string | null,
) {
  const { isOffline } = useNetworkStatus();
  const [data, setData] = useState<FitnessSummary>(EMPTY_SUMMARY);
  const [loading, setLoading] = useState(Boolean(userId));
  const refreshGeneration = useRef(0);
  const importedOwner = useRef<string | null>(null);
  const [loadedContext, setLoadedContext] = useState<{
    userId: string;
    accountDate: string | null;
  } | null>(null);

  const refresh = useCallback(async () => {
    if (!userId) {
      refreshGeneration.current += 1;
      importedOwner.current = null;
      setData(EMPTY_SUMMARY);
      setLoading(false);
      return;
    }
    if (isOffline) {
      refreshGeneration.current += 1;
      setLoading(false);
      return;
    }

    const generation = ++refreshGeneration.current;
    setLoading(true);
    const start = new Date();
    start.setMonth(start.getMonth() - 1);
    const startDate = localDateKey(start);
    const today = localDateKey(new Date());

    const weekStart = londonWeekStart(new Date());
    const [workoutsResult, metricsResult, manualActivitiesResult, importedResult] = await Promise.all([
      supabase
        .from('workout_sessions')
        .select('performed_at')
        .eq('user_id', userId)
        .gte('performed_at', new Date(start.getFullYear(), start.getMonth(), start.getDate()).toISOString())
        .order('performed_at', { ascending: false }),
      supabase
        .from('body_metrics')
        .select('metric_type,value,recorded_at,source')
        .eq('user_id', userId)
        .gte('recorded_at', new Date(start.getFullYear(), start.getMonth(), start.getDate()).toISOString())
        .order('recorded_at', { ascending: false }),
      supabase
        .from('activity_logs')
        .select('activity_date')
        .eq('user_id', userId)
        .eq('pillar', 'body')
        .gte('activity_date', startDate)
        .lte('activity_date', today)
        .order('activity_date', { ascending: false }),
      supabase
        .from('imported_workouts')
        .select('provider,native_record_id,activity_type,started_at,ended_at,duration_seconds')
        .eq('user_id', userId)
        .gte('started_at', new Date(Date.now() - 8 * 86_400_000).toISOString())
        .lte('started_at', new Date().toISOString())
        .order('started_at', { ascending: false }),
    ]);

    if (generation !== refreshGeneration.current) return;

    const workouts = (workoutsResult.error ? [] : (workoutsResult.data ?? [])) as WorkoutRow[];
    const metrics = (metricsResult.error ? [] : (metricsResult.data ?? [])) as MetricRow[];
    const manualActivities = (manualActivitiesResult.error ? [] : (manualActivitiesResult.data ?? [])) as ManualBodyActivityRow[];
    const now = new Date();
    const monthWorkouts = workouts.filter((workout) => {
      const performedAt = new Date(workout.performed_at);
      return performedAt.getMonth() === now.getMonth()
        && performedAt.getFullYear() === now.getFullYear();
    }).length;

    const weights = metrics.filter((metric) => metric.metric_type === 'weight');
    const latestWeight = weights[0]?.value;
    const previousWeight = weights[1]?.value;
    const steps = accountDate
      ? metrics.find(
          (metric) =>
            metric.metric_type === 'steps'
            && metric.recorded_at.slice(0, 10) === accountDate,
        )?.value
      : undefined;
    const activeMinutes = metrics.find(
      (metric) => metric.metric_type === 'active_mins' && metric.recorded_at.slice(0, 10) === today,
    )?.value;
    const latestLoggedDate = latestBodyActivityDate(workouts, manualActivities, metrics);

    setLoadedContext({
      userId,
      accountDate: accountDate ?? null,
    });

    const sameImportedOwner = importedOwner.current === userId;
    importedOwner.current = userId;

    setData(previous => ({
      latestLoggedDate,
      monthWorkouts,
      importedWorkouts: importedResult.error
        ? sameImportedOwner
          ? previous.importedWorkouts?.filter(
              workout => londonDateKey(new Date(workout.started_at)) >= weekStart
            ) ?? null
          : null
        : deduplicateImportedWorkouts(
            ((importedResult.data ?? []) as StoredImportedWorkout[])
              .filter(workout =>
                londonDateKey(new Date(workout.started_at)) >= weekStart
              )
          ),
      weightDisplay: previousWeight != null && latestWeight != null
        ? `${previousWeight}→${latestWeight}kg`
        : latestWeight != null
          ? `${latestWeight}kg`
          : null,
      stepsDisplay: steps != null ? Number(steps).toLocaleString() : null,
      activeDisplay: activeMinutes != null ? `${Math.round(Number(activeMinutes))} min` : null,
    }));
    if (generation === refreshGeneration.current) setLoading(false);
  }, [accountDate, isOffline, userId]);

  useEffect(() => {
    void refresh();
    return () => {
      refreshGeneration.current += 1;
    };
  }, [refresh]);

  useEffect(() => subscribeManualActivityChanges(() => { void refresh(); }), [refresh]);

  useEffect(() => subscribeHealthDataChanges(changedOwner => {
    if (userId && changedOwner === userId && !isOffline) {
      void refresh();
    }
  }), [userId, isOffline, refresh]);

  const visibleData = loadedContext?.userId !== userId
    ? EMPTY_SUMMARY
    : !accountDate || loadedContext?.accountDate !== accountDate
      ? { ...data, stepsDisplay: null }
      : data;

  return { data: visibleData, loading, refresh };
}

function localDateKey(value: Date) {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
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
