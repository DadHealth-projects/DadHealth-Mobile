import {
  normaliseWorkout,
  uniqueNativeWorkouts,
  workoutActivityName,
  type ImportedWorkout,
} from './importedWorkouts';
import { notifyHealthDataChanged } from './healthDataChanges';
import {
  parseCheckInCalendar,
} from './checkInCalendar';
import { Platform, TurboModuleRegistry } from 'react-native';

import { supabase } from './supabase';
import { healthTransport } from './healthTransport';
import { syncAppleWeights, type AppleWeightSyncResult } from './appleHealthWeight';
import { markDashboardStale } from './dashboardFreshness';
import {
  weightWorkComplete,
  scoringHealthWindow,
  invalidateHealthSyncs,
  getHealthSyncGeneration,
  scoringWorkoutMinutes,
  reconcileMetric,
  reconcileSleep,
  scoringSleepHours,
  readScoringStepTotals,
  type Interval,
  type ReadOutcome,
} from './healthSyncCore';
import { markRefreshCompleted, nextRefreshDays } from './healthRefreshWindow';

type HealthKitModule = typeof import('@kingstinct/react-native-healthkit');

export type AppleHealthCapability = 'available' | 'unsupported' | 'native_build_required';
export type AppleHealthAuthorization = 'ready' | 'request_required' | 'unknown';

export class AppleHealthError extends Error {
  constructor(
    public readonly code: 'unavailable' | 'permission_denied' | 'not_connected',
    message: string,
  ) {
    super(message);
    this.name = 'AppleHealthError';
  }
}

export type AppleHealthIntegration = {
  id: string;
  provider: 'apple_health';
  device_name: string | null;
  connected_at: string | null;
  last_sync_at: string | null;
  steps_synced_at: string | null;
  sleep_synced_at: string | null;
  workouts_synced_at: string | null;
};

export type AppleHealthSyncResult = {
  weight?: AppleWeightSyncResult;
  weightSyncFailed?: boolean;
  metricsWritten: number;
  sleepWritten: number;
  syncedAt: string | null;
  /** False when every read came back empty: Apple does not reveal whether read access was granted. */
  readableData: boolean;
};

// Steps, recorded workouts and sleep only. Resting heart rate is out of scope;
// Apple Exercise Time is replaced by actual workout durations.
const READ_TYPES = [
  'HKQuantityTypeIdentifierStepCount',
  'HKWorkoutTypeIdentifier',
  'HKCategoryTypeIdentifierSleepAnalysis',
] as const;

const APPLE_HEALTH_PROVIDER = 'apple_health';
const AUTO_SYNC_INTERVAL_MS = 15 * 60 * 1000;
const lastSyncAttempts = new Map<string, {
  generation: number;
  completedAt: number | null;
}>();
let healthKitModule: HealthKitModule | null | undefined;
const activeSyncs = new Map<string, {
  generation: number;
  promise: Promise<AppleHealthSyncResult>;
}>();

function loadHealthKit(): HealthKitModule | null {
  if (Platform.OS !== 'ios') return null;
  if (healthKitModule !== undefined) return healthKitModule;

  try {
    // Avoid loading the Nitro package in Expo Go or an older binary that does
    // not contain it. Requiring it in those binaries would fail before the UI
    // could explain that a new development build is required.
    if (!TurboModuleRegistry.get('NitroModules')) {
      healthKitModule = null;
      return null;
    }
    healthKitModule = require('@kingstinct/react-native-healthkit') as HealthKitModule;
  } catch {
    healthKitModule = null;
  }

  return healthKitModule;
}

export function getAppleHealthCapability(): AppleHealthCapability {
  if (Platform.OS !== 'ios') return 'unsupported';
  const healthKit = loadHealthKit();
  if (!healthKit) return 'native_build_required';
  return healthKit.isHealthDataAvailable() ? 'available' : 'unsupported';
}

export async function getAppleHealthAuthorization(): Promise<AppleHealthAuthorization> {
  const healthKit = loadHealthKit();
  if (!healthKit || !healthKit.isHealthDataAvailable()) return 'unknown';

  const status = await healthKit.getRequestStatusForAuthorization({
    toRead: [...READ_TYPES, 'HKQuantityTypeIdentifierBodyMass'],
    toShare: ['HKQuantityTypeIdentifierBodyMass'],
  });
  if (status === healthKit.AuthorizationRequestStatus.unnecessary) return 'ready';
  if (status === healthKit.AuthorizationRequestStatus.shouldRequest) return 'request_required';
  return 'unknown';
}

export async function getAppleHealthIntegration(userId: string): Promise<AppleHealthIntegration | null> {
  const { data, error } = await supabase
    .from('user_integrations')
    .select('id,provider,device_name,connected_at,last_sync_at,steps_synced_at,sleep_synced_at,workouts_synced_at')
    .eq('user_id', userId)
    .eq('provider', APPLE_HEALTH_PROVIDER)
    .maybeSingle();

  if (error) throw error;
  return (data as AppleHealthIntegration | null) ?? null;
}

export async function syncAppleWeightAfterWrite(
  userId: string,
): Promise<AppleWeightSyncResult | null> {
  const { client, guard } = await healthTransport(userId);

  const { data: connection, error } = await client
    .from('user_integrations')
    .select('id')
    .eq('user_id', userId)
    .eq('provider', 'apple_health')
    .maybeSingle();

  if (error) throw error;
  await guard.assertCurrent();
  if (!connection) return null;

  const healthKit = loadHealthKit();
  if (!healthKit || !healthKit.isHealthDataAvailable()) {
    throw new Error('weight_health_unavailable');
  }

  await guard.assertCurrent();

  const result = await syncAppleWeights(
    healthKit, userId, { afterWrite: true }
  );

  await guard.assertCurrent();

  if (result.imported > 0) {
    markDashboardStale(userId);
    notifyHealthDataChanged(userId);
  }

  return result;
}

export async function connectAppleHealth(userId: string): Promise<AppleHealthSyncResult> {
  const healthKit = loadHealthKit();
  if (!healthKit || !healthKit.isHealthDataAvailable()) {
    throw new AppleHealthError('unavailable', 'Apple Health is unavailable.');
  }

  const { client: healthClient, guard } = await healthTransport(userId);
  // A completed request does not prove read access: Apple never reveals denied reads.
  const requestCompleted = await healthKit.requestAuthorization({
    toRead: [...READ_TYPES, 'HKQuantityTypeIdentifierBodyMass'],
    toShare: ['HKQuantityTypeIdentifierBodyMass'],
  });
  if (!requestCompleted) {
    throw new AppleHealthError('permission_denied', 'Apple Health authorization was not completed.');
  }
  await guard.assertCurrent();
  const { error } = await healthClient.from('user_integrations').upsert(
    {
      user_id: userId,
      provider: APPLE_HEALTH_PROVIDER,
      access_token: null,
      refresh_token: null,
      device_name: 'Apple Health',
      connected_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,provider' },
  );

  if (error) throw error;
  await guard.assertCurrent();
  return syncAppleHealth(userId, 31);
}

export async function syncAppleHealth(userId: string, days = 7): Promise<AppleHealthSyncResult> {
  const generation = getHealthSyncGeneration();
  const existingSync = activeSyncs.get(userId);

  if (existingSync && existingSync.generation === generation) {
    return existingSync.promise;
  }

  const windowDays = clampDays(days);
  lastSyncAttempts.set(userId, { generation, completedAt: null });
  const sync = performAppleHealthSync(userId, windowDays);
  const entry = { generation, promise: sync };
  activeSyncs.set(userId, entry);

  try {
    const result = await sync;
    if (result.syncedAt && generation === getHealthSyncGeneration()) {
      await markRefreshCompleted('apple_health', userId, windowDays);
      if (generation !== getHealthSyncGeneration()) return result;
      lastSyncAttempts.set(userId, {
        generation,
        completedAt: Date.now(),
      });
    }
    return result;
  } finally {
    if (activeSyncs.get(userId) === entry) activeSyncs.delete(userId);
  }
}

export async function syncAppleHealthIfConnected(
  userId: string,
  options: { force?: boolean; days?: number } = {},
): Promise<AppleHealthSyncResult | null> {
  const attempt = lastSyncAttempts.get(userId);
  const current = attempt?.generation === getHealthSyncGeneration() ? attempt : undefined;
  if (!options.force && current?.completedAt != null) {
    const elapsed = Date.now() - current.completedAt;
    if (elapsed >= 0 && elapsed < AUTO_SYNC_INTERVAL_MS) return null;
  }

  const { guard } = await healthTransport(userId);
  if (getAppleHealthCapability() !== 'available') return null;

  const integration = await getAppleHealthIntegration(userId);
  await guard.assertCurrent();
  if (!integration) return null;

  if (!options.force && current?.completedAt !== null && integration.last_sync_at) {
    const elapsed = Date.now() - new Date(integration.last_sync_at).getTime();
    if (Number.isFinite(elapsed) && elapsed >= 0 && elapsed < AUTO_SYNC_INTERVAL_MS) return null;
  }

  const days = options.days ?? await nextRefreshDays('apple_health', userId);
  await guard.assertCurrent();

  const result = await syncAppleHealth(userId, days);
  await guard.assertCurrent();
  return result;
}

async function performAppleHealthSync(userId: string, days: number): Promise<AppleHealthSyncResult> {
  const { client: healthClient, guard } = await healthTransport(userId);
  const healthKit = loadHealthKit();
  if (!healthKit || !healthKit.isHealthDataAvailable()) {
    throw new AppleHealthError('unavailable', 'Apple Health is unavailable.');
  }

  const authorization = await healthKit.getRequestStatusForAuthorization({
    toRead: READ_TYPES,
  });
  await guard.assertCurrent();
  if (authorization === healthKit.AuthorizationRequestStatus.shouldRequest) {
    throw new AppleHealthError('permission_denied', 'Apple Health authorization is not ready.');
  }
  if (authorization !== healthKit.AuthorizationRequestStatus.unnecessary) {
    throw new AppleHealthError('unavailable', 'Apple Health authorization status is unknown.');
  }

  const { data: connection, error: connectionError } = await healthClient.from('user_integrations')
    .select('id').eq('user_id', userId).eq('provider', 'apple_health').maybeSingle();
  if (connectionError) throw connectionError;
  if (!connection) throw new AppleHealthError('not_connected', 'The health connection is no longer linked.');

  let weight: AppleWeightSyncResult | undefined;
  let weightSyncFailed = false;

  try {
    weight = await syncAppleWeights(healthKit, userId);
    await guard.assertCurrent();
  } catch {
    await guard.assertCurrent();
    weightSyncFailed = true;
  }

  if (weight && (weight.imported > 0 || weight.exported > 0)) {
    markDashboardStale(userId);
    notifyHealthDataChanged(userId);
  }

  const calendar = await accountCalendar(healthClient);
  const endMs = Date.now();
  const window = scoringHealthWindow(calendar, endMs, days);
  const windowDays = window.days;
  const startDate = new Date(window.startMs);
  const endDate = new Date(endMs);
  const workoutDetails: ImportedWorkout[] = [];

  const [steps, workouts, sleep] = await Promise.all([
    readOutcome(() => readScoringStepTotals(calendar, windowDays, endMs, (start, end) => queryStepSlices(healthKit, start, end))),
    readOutcome(() => queryWorkoutIntervals(healthKit, startDate, endDate, workoutDetails).then((intervals) => scoringWorkoutMinutes(intervals, calendar, window.startMs, endMs))),
    readOutcome(() => querySleepIntervals(healthKit, startDate, endDate).then((intervals) => scoringSleepHours(intervals, calendar, window.startMs, endMs))),
  ]);

  // Imported workouts feed the existing active-minutes metric only (one scoring path, no duplicate credit).
  const metrics = [...reconcileMetric('steps', steps, windowDays), ...reconcileMetric('active_mins', workouts, windowDays)];
  // Do not upload totals calculated against an outdated calendar.
  const latestCalendar = await accountCalendar(healthClient);

  if (JSON.stringify(latestCalendar) !== JSON.stringify(calendar)) {
    throw new Error('health_calendar_changed');
  }

  const sleepRows = reconcileSleep(sleep, windowDays);
  const readableData = metrics.length > 0 || sleepRows.some((row) => row.hours > 0);

  // The server takes the owner from the session token; never upload under a different session.
  await guard.assertCurrent();
  const failed = [steps, workouts, sleep].some(outcome => outcome.state === 'failed');
  // Empty health categories are valid. A completed read does not
  // prove Apple Health read authorization, but it is not a read failure.
  const complete = weightWorkComplete(weight, weightSyncFailed) && [steps, workouts, sleep].every(
    outcome => outcome.state === 'read',
  );
  const deferCompletion = complete && workoutDetails.length > 0;
  const { data, error } = await healthClient.rpc('sync_native_health_daily_data', {
    p_provider: 'apple_health',
    p_connection_id: connection.id,
    p_complete: complete && !deferCompletion,
    p_metrics: metrics,
    p_sleep: sleepRows,
  });
  // The server rejects uploads without this member's live connection (disconnected
  // elsewhere, or account deletion in progress): stop and show "not linked", don't retry.
  if (error?.message === 'integration_not_connected') {
    await guard.assertCurrent();
    throw new AppleHealthError('not_connected', 'The health connection is no longer linked.');
  }
  if (error) throw error;
  await guard.assertCurrent();

  const counts = (data ?? {}) as { metrics_written?: number; sleep_written?: number; synced_at?: string | null };
  let syncedAt = counts.synced_at ?? null;
  try {
    if (workouts.state === 'read' && workoutDetails.length > 0) {
      await guard.assertCurrent();

      const records = uniqueNativeWorkouts(workoutDetails);

      for (let offset = 0; offset < records.length; offset += 1000) {
        await guard.assertCurrent();

        const { error: workoutError } = await healthClient.rpc(
          'sync_imported_workouts',
          {
            p_provider: 'apple_health',
            p_connection_id: connection.id,
            p_workouts: records.slice(offset, offset + 1000),
          }
        );

        if (workoutError) throw workoutError;
      }
      if (deferCompletion) {
        await guard.assertCurrent();
        const finish = await healthClient.rpc('sync_native_health_daily_data', {
          p_provider: 'apple_health', p_connection_id: connection.id,
          p_complete: true, p_metrics: [], p_sleep: [],
        });
        if (finish.error) throw finish.error;
        syncedAt = finish.data?.synced_at ?? null;
      }
    }
  } finally {
    await guard.assertCurrent();
    markDashboardStale(userId);
    notifyHealthDataChanged(userId);
  }
  if (failed) throw new Error('health_read_incomplete');
  if (complete && !syncedAt) throw new Error('health_read_incomplete');
  return {
    weight,
    weightSyncFailed,
    metricsWritten: Number(counts.metrics_written ?? 0),
    sleepWritten: Number(counts.sleep_written ?? 0),
    syncedAt,
    readableData,
  };
}

/**
 * App-level disconnect: stops in-flight and future imports for this account and
 * removes the connection. It does not change iPhone permissions (Settings > Health).
 * Imported history is kept unless the member deletes their account.
 */
export async function disconnectAppleHealth(userId: string): Promise<void> {
  invalidateHealthSyncs();
  lastSyncAttempts.delete(userId);
  activeSyncs.delete(userId);
  const { client: healthClient } = await healthTransport(userId);
  const { error } = await healthClient.from('user_integrations').delete()
    .eq('user_id', userId).eq('provider', APPLE_HEALTH_PROVIDER);
  if (error) throw error;
}

/** Failed profile reads must never reinterpret history in the phone timezone. */
async function accountCalendar(client: typeof supabase) {
  const { data, error } = await client.rpc('get_scoring_calendar');
  if (error) throw error;

  const calendar = parseCheckInCalendar(data);
  if (!calendar) throw new Error('health_calendar_unavailable');

  return calendar;
}

async function readOutcome(read: () => Promise<Map<string, number>>): Promise<ReadOutcome> {
  try {
    return { state: 'read', values: await read() };
  } catch {
    return { state: 'failed' };
  }
}

/** 15-minute step totals (HealthKit de-duplicates overlapping sources), re-bucketed into account days. */
async function queryStepSlices(healthKit: HealthKitModule, startDate: Date, endDate: Date) {
  const rows = await healthKit.queryStatisticsCollectionForQuantity(
    'HKQuantityTypeIdentifierStepCount',
    ['cumulativeSum'],
    startDate,
    { minute: 15 },
    { filter: { date: { startDate, endDate, strictStartDate: true, strictEndDate: false } }, unit: 'count' },
  );
  return rows.flatMap((row) => {
    const value = row.sumQuantity?.quantity;
    if (value == null || !Number.isFinite(value) || !row.startDate) return [];
    return [{ start: new Date(row.startDate).getTime(), value }];
  });
}

/** Recorded workouts as [start, start + recorded duration]; HealthKit's duration excludes pauses. */
async function queryWorkoutIntervals(
  healthKit: HealthKitModule,
  startDate: Date,
  endDate: Date,
  details?: ImportedWorkout[],
): Promise<Interval[]> {
  const workouts = await healthKit.queryWorkoutSamples({
    limit: 0,
    ascending: true,
    filter: { date: { startDate, endDate, strictStartDate: false, strictEndDate: false } },
  });
  return workouts.flatMap((workout) => {
    const start = new Date(workout.startDate).getTime();
    const end = new Date(workout.endDate).getTime();
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return [];
    const quantity = Number(workout.duration?.quantity);
    const unit = String(workout.duration?.unit ?? 's');
    const seconds = unit === 'min' ? quantity * 60 : unit === 'hr' ? quantity * 3600 : quantity;
    const activeMs = Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds * 1000, end - start) : end - start;
    if (details) {
      const detail = normaliseWorkout(
        workout.uuid,
        workoutActivityName(
          'apple_health',
          workout.workoutActivityType,
        ),
        start,
        end,
        activeMs,
      );
      if (detail) details.push(detail);
    }

    return [[start, start + activeMs] as Interval];
  });
}

async function querySleepIntervals(healthKit: HealthKitModule, startDate: Date, endDate: Date): Promise<Interval[]> {
  const queryStart = new Date(startDate.getTime() - 86_400_000);
  const samples = await healthKit.queryCategorySamples('HKCategoryTypeIdentifierSleepAnalysis', {
    limit: 0,
    ascending: true,
    filter: { date: { startDate: queryStart, endDate, strictStartDate: false, strictEndDate: false } },
  });
  const asleepValues = new Set([1, 3, 4, 5]);
  return samples.flatMap((sample) => {
    if (!asleepValues.has(Number(sample.value))) return [];
    const start = new Date(sample.startDate).getTime();
    const end = new Date(sample.endDate).getTime();
    return Number.isFinite(start) && Number.isFinite(end) && end > start ? [[start, end] as Interval] : [];
  });
}

function clampDays(days: number) {
  if (!Number.isFinite(days)) return 7;
  return Math.max(1, Math.min(31, Math.round(days)));
}
