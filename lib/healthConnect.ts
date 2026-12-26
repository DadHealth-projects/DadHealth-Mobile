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
import { NativeModules, Platform, TurboModuleRegistry } from 'react-native';

import { supabase } from './supabase';
import { healthTransport } from './healthTransport';
import { syncHealthConnectWeights, type HealthConnectWeightSyncResult } from './healthConnectWeight';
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

type HealthConnectModule = typeof import('react-native-health-connect');
type HealthConnectPermission = {
  accessType: 'read';
  recordType: 'Steps' | 'ExerciseSession' | 'SleepSession';
};

export type HealthConnectCapability =
  | 'available'
  | 'unsupported'
  | 'unavailable'
  | 'provider_update_required'
  | 'native_build_required';
export type HealthConnectAuthorization = 'ready' | 'partial' | 'request_required' | 'unknown';

export class HealthConnectError extends Error {
  constructor(
    public readonly code: 'unavailable' | 'provider_update_required' | 'permission_denied' | 'not_connected',
    message: string,
  ) {
    super(message);
    this.name = 'HealthConnectError';
  }
}

export type HealthConnectIntegration = {
  id: string;
  provider: 'health_connect';
  device_name: string | null;
  connected_at: string | null;
  last_sync_at: string | null;
  steps_synced_at: string | null;
  sleep_synced_at: string | null;
  workouts_synced_at: string | null;
};

export type HealthConnectSyncResult = {
  weight?: HealthConnectWeightSyncResult;
  weightSyncFailed?: boolean;
  metricsWritten: number;
  sleepWritten: number;
  syncedAt: string | null;
  /** False when no steps, exercise or sleep data was readable in the window. */
  readableData: boolean;
};

const READ_PERMISSIONS: HealthConnectPermission[] = [
  { accessType: 'read', recordType: 'Steps' },
  { accessType: 'read', recordType: 'ExerciseSession' },
  { accessType: 'read', recordType: 'SleepSession' },
];
const HEALTH_CONNECT_PROVIDER = 'health_connect';
const AUTO_SYNC_INTERVAL_MS = 15 * 60 * 1000;
const lastSyncAttempts = new Map<string, {
  generation: number;
  completedAt: number | null;
}>();
const MAX_PAGE_SIZE = 1000;
const ASLEEP_STAGE_TYPES = new Set([2, 4, 5, 6]);

let healthConnectModule: HealthConnectModule | null | undefined;
const activeSyncs = new Map<string, {
  generation: number;
  promise: Promise<HealthConnectSyncResult>;
}>();

function loadHealthConnect(): HealthConnectModule | null {
  if (Platform.OS !== 'android') return null;
  if (healthConnectModule !== undefined) return healthConnectModule;

  try {
    const nativeModule = NativeModules.HealthConnect ?? TurboModuleRegistry.get('HealthConnect');
    if (!nativeModule) {
      healthConnectModule = null;
      return null;
    }
    healthConnectModule = require('react-native-health-connect') as HealthConnectModule;
  } catch {
    healthConnectModule = null;
  }

  return healthConnectModule;
}

export async function getHealthConnectCapability(): Promise<HealthConnectCapability> {
  if (Platform.OS !== 'android') return 'unsupported';
  const healthConnect = loadHealthConnect();
  if (!healthConnect) return 'native_build_required';

  try {
    const status = await healthConnect.getSdkStatus();
    if (status === healthConnect.SdkAvailabilityStatus.SDK_AVAILABLE) return 'available';
    if (status === healthConnect.SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) {
      return 'provider_update_required';
    }
    return 'unavailable';
  } catch {
    return 'unavailable';
  }
}

export async function getHealthConnectAuthorization(): Promise<HealthConnectAuthorization> {
  const healthConnect = await initializeAvailableHealthConnect();
  const granted = await healthConnect.getGrantedPermissions();
  const grantedTypes = getGrantedRecordTypes(granted);
  const weightRead = granted.some(
    permission => permission.recordType === 'Weight'
      && permission.accessType === 'read',
  );
  const weightWrite = granted.some(
    permission => permission.recordType === 'Weight'
      && permission.accessType === 'write',
  );

  if (grantedTypes.size === READ_PERMISSIONS.length
      && weightRead && weightWrite) return 'ready';

  if (grantedTypes.size > 0 || weightRead || weightWrite) return 'partial';
  return 'request_required';
}

export async function getHealthConnectIntegration(userId: string): Promise<HealthConnectIntegration | null> {
  if (Platform.OS !== 'android') return null;
  const { data, error } = await supabase
    .from('user_integrations')
    .select('id,provider,device_name,connected_at,last_sync_at,steps_synced_at,sleep_synced_at,workouts_synced_at')
    .eq('user_id', userId)
    .eq('provider', HEALTH_CONNECT_PROVIDER)
    .maybeSingle();

  if (error) throw error;
  return (data as HealthConnectIntegration | null) ?? null;
}

export async function syncHealthConnectWeightAfterWrite(
  userId: string,
): Promise<HealthConnectWeightSyncResult | null> {
  const { client, guard } = await healthTransport(userId);

  const { data: connection, error } = await client
    .from('user_integrations')
    .select('id')
    .eq('user_id', userId)
    .eq('provider', 'health_connect')
    .maybeSingle();

  if (error) throw error;
  await guard.assertCurrent();
  if (!connection) return null;

  const healthConnect = await initializeAvailableHealthConnect();

  await guard.assertCurrent();

  const result = await syncHealthConnectWeights(
    healthConnect, userId, { afterWrite: true }
  );

  await guard.assertCurrent();

  if (result.imported > 0) {
    markDashboardStale(userId);
    notifyHealthDataChanged(userId);
  }

  return result;
}

export async function connectHealthConnect(userId: string): Promise<HealthConnectSyncResult> {
  const { client: healthClient, guard } = await healthTransport(userId);
  const healthConnect = await initializeAvailableHealthConnect();
  await guard.assertCurrent();
  await healthConnect.requestPermission([
    ...READ_PERMISSIONS,
    { accessType: 'read', recordType: 'Weight' },
    { accessType: 'write', recordType: 'Weight' },
  ]);
  await guard.assertCurrent();

  const granted = await healthConnect.getGrantedPermissions();
  await guard.assertCurrent();

  const hasWeightAccess = granted.some(
    permission => permission.recordType === 'Weight'
      && (permission.accessType === 'read' || permission.accessType === 'write'),
  );

  if (getGrantedRecordTypes(granted).size === 0 && !hasWeightAccess) {
    throw new HealthConnectError('permission_denied', 'Health Connect access was not enabled.');
  }
  await guard.assertCurrent();

  const connectedAt = new Date().toISOString();
  const { error } = await healthClient.from('user_integrations').upsert(
    {
      user_id: userId,
      provider: HEALTH_CONNECT_PROVIDER,
      access_token: null,
      refresh_token: null,
      device_name: 'Health Connect',
      connected_at: connectedAt,
    },
    { onConflict: 'user_id,provider' },
  );

  if (error) throw error;
  await guard.assertCurrent();
  return syncHealthConnect(userId, 30);
}

export async function syncHealthConnect(userId: string, days = 7): Promise<HealthConnectSyncResult> {
  const generation = getHealthSyncGeneration();
  const existingSync = activeSyncs.get(userId);

  if (existingSync && existingSync.generation === generation) {
    return existingSync.promise;
  }

  const windowDays = clampDays(days);
  lastSyncAttempts.set(userId, { generation, completedAt: null });
  const sync = performHealthConnectSync(userId, windowDays);
  const entry = { generation, promise: sync };
  activeSyncs.set(userId, entry);

  try {
    const result = await sync;
    const weightOnlyCompleted =
      !result.syncedAt
      && result.weight !== undefined
      && weightWorkComplete(result.weight, Boolean(result.weightSyncFailed));

    if ((result.syncedAt || weightOnlyCompleted)
        && generation === getHealthSyncGeneration()) {
      if (result.syncedAt) await markRefreshCompleted('health_connect', userId, windowDays);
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

export async function syncHealthConnectIfConnected(
  userId: string,
  options: { force?: boolean; days?: number } = {},
): Promise<HealthConnectSyncResult | null> {
  const attempt = lastSyncAttempts.get(userId);
  const current = attempt?.generation === getHealthSyncGeneration() ? attempt : undefined;
  if (!options.force && current?.completedAt != null) {
    const elapsed = Date.now() - current.completedAt;
    if (elapsed >= 0 && elapsed < AUTO_SYNC_INTERVAL_MS) return null;
  }

  const { guard } = await healthTransport(userId);
  if (await getHealthConnectCapability() !== 'available') return null;

  const integration = await getHealthConnectIntegration(userId);
  await guard.assertCurrent();
  if (!integration) return null;

  if (!options.force && current?.completedAt !== null && integration.last_sync_at) {
    const elapsed = Date.now() - new Date(integration.last_sync_at).getTime();
    if (Number.isFinite(elapsed) && elapsed >= 0 && elapsed < AUTO_SYNC_INTERVAL_MS) return null;
  }

  const days = options.days ?? await nextRefreshDays('health_connect', userId);
  await guard.assertCurrent();

  const result = await syncHealthConnect(userId, days);
  await guard.assertCurrent();
  return result;
}

export function openHealthConnectSettings() {
  const healthConnect = loadHealthConnect();
  if (!healthConnect) return;
  return healthConnect.openHealthConnectSettings();
}

async function performHealthConnectSync(userId: string, days: number): Promise<HealthConnectSyncResult> {
  const { client: healthClient, guard } = await healthTransport(userId);
  const healthConnect = await initializeAvailableHealthConnect();
  const permissions = await healthConnect.getGrantedPermissions();
  await guard.assertCurrent();

  const granted = getGrantedRecordTypes(permissions);
  const hasWeightAccess = permissions.some(
    permission => permission.recordType === 'Weight'
      && (permission.accessType === 'read' || permission.accessType === 'write'),
  );

  if (granted.size === 0 && !hasWeightAccess) {
    throw new HealthConnectError('permission_denied', 'Health Connect access is not enabled.');
  }

  const { data: connection, error: connectionError } = await healthClient.from('user_integrations')
    .select('id').eq('user_id', userId).eq('provider', 'health_connect').maybeSingle();
  if (connectionError) throw connectionError;
  if (!connection) throw new HealthConnectError('not_connected', 'The health connection is no longer linked.');

  let weight: HealthConnectWeightSyncResult | undefined;
  let weightSyncFailed = false;

  try {
    weight = await syncHealthConnectWeights(healthConnect, userId);
    await guard.assertCurrent();
  } catch {
    await guard.assertCurrent();
    weightSyncFailed = true;
  }

  if (weight && (weight.imported > 0 || weight.exported > 0)) {
    markDashboardStale(userId);
    notifyHealthDataChanged(userId);
  }

  if (granted.size === 0) {
    return {
      weight,
      weightSyncFailed,
      metricsWritten: 0,
      sleepWritten: 0,
      syncedAt: null,
      readableData: false,
    };
  }

  const calendar = await accountCalendar(healthClient);
  const endMs = Date.now();
  const window = scoringHealthWindow(calendar, endMs, days);
  const windowDays = window.days;
  const startDate = new Date(window.startMs);
  const endDate = new Date(endMs);
  const workoutDetails: ImportedWorkout[] = [];
  const notPermitted: ReadOutcome = { state: 'not_permitted' };

  let [steps, exercise, sleep] = await Promise.all([
    granted.has('Steps')
      ? readOutcome('steps', () => readScoringStepTotals(calendar, windowDays, endMs, (start, end) => queryStepSlices(healthConnect, start, end)))
      : Promise.resolve(notPermitted),
    granted.has('ExerciseSession')
      ? readOutcome('exercise', () => queryExerciseIntervals(healthConnect, startDate, endDate, workoutDetails).then((intervals) => scoringWorkoutMinutes(intervals, calendar, window.startMs, endMs)))
      : Promise.resolve(notPermitted),
    granted.has('SleepSession')
      ? readOutcome('sleep', () => querySleepIntervals(healthConnect, startDate, endDate).then((intervals) => scoringSleepHours(intervals.intervals, calendar, window.startMs, endMs, intervals.sessions)))
      : Promise.resolve(notPermitted),
  ]);

  // Do not upload totals calculated against an outdated calendar.
  const latestCalendar = await accountCalendar(healthClient);

  if (JSON.stringify(latestCalendar) !== JSON.stringify(calendar)) {
    throw new Error('health_calendar_changed');
  }

  // Recheck permissions after the calendar request, as close
  // to the upload as possible.
  const stillGranted = getGrantedRecordTypes(
    await healthConnect.getGrantedPermissions()
  );

  if (!stillGranted.has('Steps')) steps = notPermitted;
  if (!stillGranted.has('ExerciseSession')) exercise = notPermitted;
  if (!stillGranted.has('SleepSession')) sleep = notPermitted;

  if (stillGranted.size === 0) {
    throw new HealthConnectError(
      'permission_denied',
      'Health Connect access is not enabled.'
    );
  }

  const metrics = [
    ...reconcileMetric('steps', steps, windowDays, true),
    ...reconcileMetric('active_mins', exercise, windowDays, true),
  ];

  const sleepRows = reconcileSleep(sleep, windowDays, true);

  // The server takes the owner from the session token; never upload under a different session.
  await guard.assertCurrent();
  const outcomes = [steps, exercise, sleep];
  const failed = outcomes.some(outcome => outcome.state === 'failed');
  const hasSuccessfulRead = outcomes.some(outcome => outcome.state === 'read');

  const permissionsChanged = [
    'Steps',
    'ExerciseSession',
    'SleepSession',
  ].some(type =>
    granted.has(type as Parameters<typeof granted.has>[0])
      !== stillGranted.has(type as Parameters<typeof stillGranted.has>[0])
  );

  const complete = weightWorkComplete(weight, weightSyncFailed) && !failed && hasSuccessfulRead && !permissionsChanged;
  const deferCompletion = complete && workoutDetails.length > 0;
  const { data, error } = await healthClient.rpc('sync_native_health_daily_data', {
    p_provider: 'health_connect',
    p_connection_id: connection.id,
    p_complete: complete && !deferCompletion,
    p_metrics: metrics,
    p_sleep: sleepRows,
  });
  // The server rejects uploads without this member's live connection (disconnected
  // elsewhere, or account deletion in progress): stop and show "not linked", don't retry.
  if (error?.message === 'integration_not_connected') {
    await guard.assertCurrent();
    throw new HealthConnectError('not_connected', 'The health connection is no longer linked.');
  }
  if (error) throw error;
  await guard.assertCurrent();

  const counts = (data ?? {}) as { metrics_written?: number; sleep_written?: number; synced_at?: string | null };
  let syncedAt = counts.synced_at ?? null;
  try {
    if (exercise.state === 'read' && workoutDetails.length > 0) {
    const currentPermissions = getGrantedRecordTypes(
      await healthConnect.getGrantedPermissions()
    );
    if (!currentPermissions.has('ExerciseSession')) {
      throw new Error('health_read_incomplete');
    }
      await guard.assertCurrent();

      const records = uniqueNativeWorkouts(workoutDetails);

      for (let offset = 0; offset < records.length; offset += 1000) {
        await guard.assertCurrent();

        const { error: workoutError } = await healthClient.rpc(
          'sync_imported_workouts',
          {
            p_provider: 'health_connect',
            p_connection_id: connection.id,
            p_workouts: records.slice(offset, offset + 1000),
          }
        );

        if (workoutError) throw workoutError;
      }
      if (deferCompletion) {
        await guard.assertCurrent();
        const finish = await healthClient.rpc('sync_native_health_daily_data', {
          p_provider: 'health_connect', p_connection_id: connection.id,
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
  if (failed || !hasSuccessfulRead || permissionsChanged) {
    throw new Error('health_read_incomplete');
  }
  if (complete && !syncedAt) throw new Error('health_read_incomplete');
  return {
    weight,
    weightSyncFailed,
    metricsWritten: Number(counts.metrics_written ?? 0),
    sleepWritten: Number(counts.sleep_written ?? 0),
    syncedAt,
    readableData: metrics.some((row) => row.value > 0) || sleepRows.some((row) => row.hours > 0),
  };
}

/**
 * App-level disconnect: stops in-flight and future imports for this account and
 * removes the connection. Health Connect permissions are managed in Health Connect.
 * Imported history is kept unless the member deletes their account.
 */
export async function disconnectHealthConnect(userId: string): Promise<void> {
  invalidateHealthSyncs();
  lastSyncAttempts.delete(userId);
  activeSyncs.delete(userId);
  const { client: healthClient } = await healthTransport(userId);
  const { error } = await healthClient.from('user_integrations').delete()
    .eq('user_id', userId).eq('provider', HEALTH_CONNECT_PROVIDER);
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

async function readOutcome(_metric: string, read: () => Promise<Map<string, number>>): Promise<ReadOutcome> {
  try {
    return { state: 'read', values: await read() };
  } catch {
    return { state: 'failed' };
  }
}

/** 15-minute step totals (Health Connect de-duplicates by app priority), re-bucketed into account days. */
async function queryStepSlices(healthConnect: HealthConnectModule, startDate: Date, endDate: Date) {
  const groups = await healthConnect.aggregateGroupByDuration({
    recordType: 'Steps',
    timeRangeFilter: dateRange(startDate, endDate),
    timeRangeSlicer: { duration: 'MINUTES', length: 15 },
  });
  return groups.flatMap((group) => {
    const value = Number(group.result.COUNT_TOTAL ?? 0);
    const start = new Date(group.startTime).getTime();
    return Number.isFinite(value) && Number.isFinite(start) ? [{ start, value }] : [];
  });
}

/** Actual exercise-session intervals; overlapping sessions from several apps count once. */
async function queryExerciseIntervals(
  healthConnect: HealthConnectModule,
  startDate: Date,
  endDate: Date,
  details?: ImportedWorkout[],
): Promise<Interval[]> {
  const records = await readAllRecords(
    healthConnect, 'ExerciseSession', startDate, endDate
  );

  return records.flatMap((record) => {
    const start = new Date(record.startTime).getTime();
    const end = new Date(record.endTime).getTime();

    if (!Number.isFinite(start) ||
        !Number.isFinite(end) ||
        end <= start) return [];

    if (details) {
      const detail = normaliseWorkout(
        record.metadata?.id,
        workoutActivityName(
          'health_connect',
          record.exerciseType,
        ),
        start,
        end,
        end - start,
      );
      if (detail) details.push(detail);
    }

    return [[start, end] as Interval];
  });
}

async function querySleepIntervals(
  healthConnect: HealthConnectModule,
  startDate: Date,
  endDate: Date,
): Promise<{ intervals: Interval[]; sessions: Interval[] }> {
  const queryStart = new Date(startDate.getTime() - 86_400_000);
  const records = await readAllRecords(
    healthConnect, 'SleepSession', queryStart, endDate
  );

  const intervals: Interval[] = [];
  const sessions: Interval[] = [];

  for (const record of records) {
    const start = new Date(record.startTime).getTime();
    const end = new Date(record.endTime).getTime();

    if (!Number.isFinite(start)
      || !Number.isFinite(end)
      || end <= start) continue;

    sessions.push([start, end]);

    const stages = record.stages ?? [];

    if (stages.length === 0) {
      intervals.push([start, end]);
      continue;
    }

    for (const stage of stages) {
      if (!ASLEEP_STAGE_TYPES.has(Number(stage.stage))) continue;

      const stageStart = Math.max(
        start,
        new Date(stage.startTime).getTime(),
      );

      const stageEnd = Math.min(
        end,
        new Date(stage.endTime).getTime(),
      );

      if (Number.isFinite(stageStart)
        && Number.isFinite(stageEnd)
        && stageEnd > stageStart) {
        intervals.push([stageStart, stageEnd]);
      }
    }
  }

  return { intervals, sessions };
}


async function readAllRecords(
  healthConnect: HealthConnectModule,
  recordType: 'ExerciseSession' | 'SleepSession',
  startDate: Date,
  endDate: Date,
) {
  const records: Array<Awaited<ReturnType<HealthConnectModule['readRecords']>>['records'][number]> = [];
  let pageToken: string | undefined;

  do {
    const page = await healthConnect.readRecords(recordType, {
      timeRangeFilter: dateRange(startDate, endDate),
      ascendingOrder: true,
      pageSize: MAX_PAGE_SIZE,
      ...(pageToken ? { pageToken } : {}),
    });
    records.push(...page.records);
    pageToken = page.pageToken;
  } while (pageToken);

  return records as Array<{
    startTime: string;
    endTime: string;
    metadata?: { id?: string };
    exerciseType?: number;
    stages?: Array<{ startTime: string; endTime: string; stage: number }>;
  }>;
}

async function initializeAvailableHealthConnect() {
  const capability = await getHealthConnectCapability();
  if (capability === 'provider_update_required') {
    throw new HealthConnectError('provider_update_required', 'Health Connect needs to be updated.');
  }
  if (capability !== 'available') {
    throw new HealthConnectError('unavailable', 'Health Connect is unavailable.');
  }

  const healthConnect = loadHealthConnect();
  if (!healthConnect || !(await healthConnect.initialize())) {
    throw new HealthConnectError('unavailable', 'Health Connect is unavailable.');
  }
  return healthConnect;
}

function getGrantedRecordTypes(permissions: ReadonlyArray<{ accessType?: string; recordType?: string }>) {
  const approved = new Set(READ_PERMISSIONS.map((permission) => permission.recordType));
  return new Set(
    permissions
      .filter((permission) => permission.accessType === 'read' && approved.has(permission.recordType as HealthConnectPermission['recordType']))
      .map((permission) => permission.recordType as HealthConnectPermission['recordType']),
  );
}

function dateRange(startDate: Date, endDate: Date) {
  return {
    operator: 'between' as const,
    startTime: startDate.toISOString(),
    endTime: endDate.toISOString(),
  };
}





function clampDays(days: number) {
  if (!Number.isFinite(days)) return 7;
  return Math.max(1, Math.min(30, Math.round(days)));
}
