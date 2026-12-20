import { healthTransport } from './healthTransport';

type HealthKit = typeof import('@kingstinct/react-native-healthkit');
type Guard = Awaited<ReturnType<typeof healthTransport>>['guard'];

const BODY_MASS = 'HKQuantityTypeIdentifierBodyMass';
const APP_BUNDLE = 'co.uk.dadhealth';

export type AppleWeightImport = {
  native_record_id: string;
  native_origin: string;
  weight_kg: number;
  logged_at: string;
};

export type PendingAppleWeight = {
  id: string;
  user_id: string;
  source: 'manual';
  weight_kg: number | null;
  logged_at: string | null;
  revision: number;
  deleted_at: string | null;
};

export async function readAppleWeights(
  healthKit: HealthKit,
  guard: Guard,
): Promise<AppleWeightImport[]> {
  await guard.assertCurrent();

  const end = new Date();
  const recentStart = new Date(end.getTime() - 31 * 86400000);
  const records = new Map<string, AppleWeightImport>();

  const samples = await healthKit.queryQuantitySamples(BODY_MASS, {
    limit: 0,
    ascending: false,
    unit: 'kg',
    filter: {
      date: {
        startDate: recentStart,
        endDate: end,
        strictStartDate: true,
      },
    },
  });

  await guard.assertCurrent();

  const collect = (sample: (typeof samples)[number]) => {
    const origin = sample.sourceRevision?.source?.bundleIdentifier;
    const kg = sample.quantity;
    const loggedAt = new Date(sample.startDate).getTime();

    if (
      typeof origin !== 'string'
      || !origin.trim()
      || origin.trim().toLowerCase() === APP_BUNDLE
      || !sample.uuid
      || !Number.isFinite(kg)
      || kg <= 0
      || !Number.isFinite(loggedAt)
      || loggedAt > end.getTime()
    ) return;

    records.set(sample.uuid, {
      native_record_id: sample.uuid,
      native_origin: origin,
      weight_kg: kg,
      logged_at: new Date(loggedAt).toISOString(),
    });
  };

  for (const sample of samples) collect(sample);

  if (records.size === 0) {
    const older = await healthKit.queryQuantitySamples(BODY_MASS, {
      limit: 100,
      ascending: false,
      unit: 'kg',
      filter: {
        date: {
          endDate: recentStart,
        },
      },
    });

    await guard.assertCurrent();

    for (const sample of older) {
      collect(sample);
      if (records.size > 0) break;
    }
  }

  return Array.from(records.values());
}

export async function writeAppleWeight(
  healthKit: HealthKit,
  guard: Guard,
  entry: PendingAppleWeight,
): Promise<boolean> {
  await guard.assertCurrent();

  if (
    entry.user_id !== guard.userId
    || entry.source !== 'manual'
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(entry.id)
    || !Number.isInteger(entry.revision)
    || entry.revision < 1
  ) {
    throw new Error('invalid_native_weight_entry');
  }

  if (
    healthKit.authorizationStatusFor(BODY_MASS)
      !== healthKit.AuthorizationStatus.sharingAuthorized
  ) {
    return false;
  }

  const syncId = `dadhealth-weight:${entry.id}`;

  if (entry.deleted_at) {
    await guard.assertCurrent();

    await healthKit.deleteObjects(BODY_MASS, {
      metadata: {
        withMetadataKey: 'HKSyncIdentifier',
        operatorType: 4,
        value: syncId,
      },
    });

    await guard.assertCurrent();
    return true;
  }

  if (
    entry.weight_kg === null
    || !Number.isFinite(entry.weight_kg)
    || entry.weight_kg <= 0
    || !entry.logged_at
  ) {
    throw new Error('invalid_native_weight_measurement');
  }

  const date = new Date(entry.logged_at);

  if (!Number.isFinite(date.getTime())) {
    throw new Error('invalid_native_weight_date');
  }

  await guard.assertCurrent();

  const saved = await healthKit.saveQuantitySample(
    BODY_MASS,
    'kg',
    entry.weight_kg,
    date,
    date,
    {
      HKSyncIdentifier: syncId,
      HKSyncVersion: entry.revision,
      HKWasUserEntered: true,
    },
  );

  await guard.assertCurrent();

  if (!saved) {
    throw new Error('native_weight_save_unconfirmed');
  }

  return true;
}


export type AppleWeightSyncResult = {
  imported: number;
  exported: number;
  writePermission: boolean;
  pending: boolean;
  importFailed: boolean;
  exportConflict?: boolean;
};

let activeWeightSync: {
  owner: string;
  promise: Promise<AppleWeightSyncResult>;
} | null = null;

export async function syncAppleWeights(
  healthKit: HealthKit,
  userId: string,
  options: { afterWrite?: boolean } = {},
): Promise<AppleWeightSyncResult> {
  const { guard } = await healthTransport(userId);
  await guard.assertCurrent();

  while (activeWeightSync) {
    const current = activeWeightSync;

    if (current.owner !== userId) {
      throw new Error('weight_sync_busy');
    }

    if (!options.afterWrite) return current.promise;

    try {
      await current.promise;
    } catch {
      await guard.assertCurrent();
    }

    await guard.assertCurrent();
  }

  const promise = performAppleWeightSync(healthKit, userId);
  const operation = { owner: userId, promise };
  activeWeightSync = operation;

  try {
    return await promise;
  } finally {
    if (activeWeightSync === operation) {
      activeWeightSync = null;
    }
  }
}

async function performAppleWeightSync(
  healthKit: HealthKit,
  userId: string,
): Promise<AppleWeightSyncResult> {
  const { client, guard } = await healthTransport(userId);

  const { data: connection, error: connectionError } = await client
    .from('user_integrations')
    .select('id')
    .eq('user_id', userId)
    .eq('provider', 'apple_health')
    .maybeSingle();

  if (connectionError) throw connectionError;
  await guard.assertCurrent();

  if (!connection) {
    throw new Error('weight_health_not_connected');
  }

  let imported = 0;
  let exported = 0;

  let importFailed = false;

  try {
    const records = await readAppleWeights(healthKit, guard);

    for (let offset = 0; offset < records.length; offset += 1000) {
      await guard.assertCurrent();

      const { data, error } = await client.rpc(
        'sync_imported_weights',
        {
          p_provider: 'apple_health',
          p_connection_id: connection.id,
          p_weights: records.slice(offset, offset + 1000),
        },
      );

      if (error) throw error;
      await guard.assertCurrent();

      if (typeof data !== 'number'
          || !Number.isInteger(data)
          || data < 0) {
        throw new Error('weight_import_unconfirmed');
      }

      imported += data;
    }
  } catch {
    await guard.assertCurrent();
    importFailed = true;
  }

  const { data: pending, error: pendingError } = await client.rpc(
    'get_pending_weight_sync',
    {
      p_provider: 'apple_health',
      p_connection_id: connection.id,
    },
  );

  if (pendingError) throw pendingError;
  await guard.assertCurrent();

  if (!Array.isArray(pending)) {
    throw new Error('weight_pending_unavailable');
  }

  const writePermission =
    healthKit.authorizationStatusFor(BODY_MASS)
      === healthKit.AuthorizationStatus.sharingAuthorized;

  if (!writePermission) {
    return {
      imported,
      exported,
      importFailed,
      writePermission,
      pending: pending.length > 0,
    };
  }

  for (const entry of pending as PendingAppleWeight[]) {
    await guard.assertCurrent();

    const written = await writeAppleWeight(
      healthKit,
      guard,
      entry,
    );

    if (!written) {
      return {
        imported,
        exported,
        importFailed,
        writePermission: false,
        pending: true,
      };
    }

    await guard.assertCurrent();

    const { data: acknowledged, error } = await client.rpc(
      'acknowledge_weight_sync',
      {
        p_provider: 'apple_health',
        p_connection_id: connection.id,
        p_id: entry.id,
        p_revision: entry.revision,
      },
    );

    if (error) throw error;
    await guard.assertCurrent();

    if (acknowledged !== true) {
      return {
        imported,
        exported,
        importFailed,
        exportConflict: true,
        writePermission,
        pending: true,
      };
    }

    exported++;
  }

  return {
    imported,
    exported,
    importFailed,
    writePermission,
    pending: pending.length >= 100,
  };
}
