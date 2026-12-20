import { healthTransport } from './healthTransport';

type HealthConnect = typeof import('react-native-health-connect');
type Guard = Awaited<ReturnType<typeof healthTransport>>['guard'];

const APP_PACKAGE = 'co.uk.dadhealth';
const MAX_PAGE_SIZE = 1000;

export type HealthConnectWeightImport = {
  native_record_id: string;
  native_origin: string;
  weight_kg: number;
  logged_at: string;
};

export type PendingHealthConnectWeight = {
  id: string;
  user_id: string;
  source: 'manual';
  weight_kg: number | null;
  logged_at: string | null;
  revision: number;
  deleted_at: string | null;
};

export async function getWeightPermissions(
  healthConnect: HealthConnect,
  guard: Guard,
): Promise<{ read: boolean; write: boolean }> {
  await guard.assertCurrent();

  const permissions = await healthConnect.getGrantedPermissions();

  await guard.assertCurrent();

  return {
    read: permissions.some(
      p => p.recordType === 'Weight' && p.accessType === 'read',
    ),
    write: permissions.some(
      p => p.recordType === 'Weight' && p.accessType === 'write',
    ),
  };
}

export async function readHealthConnectWeights(
  healthConnect: HealthConnect,
  guard: Guard,
): Promise<HealthConnectWeightImport[]> {
  const permissions = await getWeightPermissions(
    healthConnect,
    guard,
  );

  if (!permissions.read) {
    throw new Error('native_weight_read_not_permitted');
  }

  const end = new Date();
  const start = new Date(end.getTime() - 30 * 86400000);

  const records = new Map<string, HealthConnectWeightImport>();
  const seenTokens = new Set<string>();

  let pageToken: string | undefined;

  do {
    await guard.assertCurrent();

    const page = await healthConnect.readRecords('Weight', {
      timeRangeFilter: {
        operator: 'between',
        startTime: start.toISOString(),
        endTime: end.toISOString(),
      },
      ascendingOrder: false,
      pageSize: MAX_PAGE_SIZE,
      ...(pageToken ? { pageToken } : {}),
    });

    await guard.assertCurrent();

    for (const record of page.records) {
      const id = record.metadata?.id;
      const origin = record.metadata?.dataOrigin;
      const kg = record.weight?.inKilograms;
      const loggedAt = new Date(record.time).getTime();

      if (
        typeof id !== 'string'
        || !id.trim()
        || id.length > 255
        || typeof origin !== 'string'
        || !origin.trim()
        || origin.trim().toLowerCase() === APP_PACKAGE
        || typeof kg !== 'number'
        || !Number.isFinite(kg)
        || kg <= 0
        || !Number.isFinite(loggedAt)
        || loggedAt > end.getTime()
      ) continue;

      records.set(id, {
        native_record_id: id,
        native_origin: origin,
        weight_kg: kg,
        logged_at: new Date(loggedAt).toISOString(),
      });
    }

    pageToken = page.pageToken;

    if (pageToken) {
      if (seenTokens.has(pageToken)) {
        throw new Error('native_weight_pagination_repeated');
      }

      seenTokens.add(pageToken);
    }
  } while (pageToken);

  if (records.size === 0) {
    await guard.assertCurrent();

    const historical = await healthConnect.readRecords('Weight', {
      timeRangeFilter: {
        operator: 'before',
        endTime: start.toISOString(),
      },
      ascendingOrder: false,
      pageSize: 100,
    }).catch(() => null);

    await guard.assertCurrent();

    if (historical) {
      for (const record of historical.records) {
        const id = record.metadata?.id;
        const origin = record.metadata?.dataOrigin;
        const kg = record.weight?.inKilograms;
        const loggedAt = new Date(record.time).getTime();

        if (
          typeof id !== 'string'
          || !id.trim()
          || id.length > 255
          || typeof origin !== 'string'
          || !origin.trim()
          || origin.trim().toLowerCase() === APP_PACKAGE
          || typeof kg !== 'number'
          || !Number.isFinite(kg)
          || kg <= 0
          || !Number.isFinite(loggedAt)
          || loggedAt > end.getTime()
        ) continue;

        records.set(id, {
          native_record_id: id,
          native_origin: origin,
          weight_kg: kg,
          logged_at: new Date(loggedAt).toISOString(),
        });

        break;
      }
    }
  }

  return Array.from(records.values());
}

export async function writeHealthConnectWeight(
  healthConnect: HealthConnect,
  guard: Guard,
  entry: PendingHealthConnectWeight,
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

  const permissions = await getWeightPermissions(
    healthConnect,
    guard,
  );

  if (!permissions.write) return false;

  const clientRecordId = `dadhealth-weight:${entry.id}`;

  if (entry.deleted_at) {
    await guard.assertCurrent();

    await healthConnect.deleteRecordsByUuids(
      'Weight',
      [],
      [clientRecordId],
    );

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

  const saved = await healthConnect.insertRecords([{
    recordType: 'Weight',
    time: date.toISOString(),
    weight: {
      value: entry.weight_kg,
      unit: 'kilograms',
    },
    metadata: {
      clientRecordId,
      clientRecordVersion: entry.revision,
      recordingMethod: 3,
    },
  }]);

  await guard.assertCurrent();

  if (
    !Array.isArray(saved)
    || saved.length !== 1
    || typeof saved[0] !== 'string'
    || !saved[0].trim()
  ) {
    throw new Error('native_weight_save_unconfirmed');
  }

  return true;
}

export type HealthConnectWeightSyncResult = {
  imported: number;
  exported: number;
  writePermission: boolean;
  pending: boolean;
  importFailed: boolean;
  exportConflict?: boolean;
};

let activeWeightSync: {
  owner: string;
  promise: Promise<HealthConnectWeightSyncResult>;
} | null = null;

export async function syncHealthConnectWeights(
  healthConnect: HealthConnect,
  userId: string,
  options: { afterWrite?: boolean } = {},
): Promise<HealthConnectWeightSyncResult> {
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

  const promise = performHealthConnectWeightSync(healthConnect, userId);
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

async function performHealthConnectWeightSync(
  healthConnect: HealthConnect,
  userId: string,
): Promise<HealthConnectWeightSyncResult> {
  const { client, guard } = await healthTransport(userId);

  const { data: connection, error: connectionError } = await client
    .from('user_integrations')
    .select('id')
    .eq('user_id', userId)
    .eq('provider', 'health_connect')
    .maybeSingle();

  if (connectionError) throw connectionError;
  await guard.assertCurrent();

  if (!connection) {
    throw new Error('weight_health_not_connected');
  }

  let imported = 0;
  let exported = 0;

  let importFailed = false;

  const { read: readPermission } =
    await getWeightPermissions(healthConnect, guard);

  if (readPermission) {
    try {
      const records = await readHealthConnectWeights(healthConnect, guard);

      for (let offset = 0; offset < records.length; offset += 1000) {
        await guard.assertCurrent();

        const { data, error } = await client.rpc(
          'sync_imported_weights',
          {
            p_provider: 'health_connect',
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
  }

  const { data: pending, error: pendingError } = await client.rpc(
    'get_pending_weight_sync',
    {
      p_provider: 'health_connect',
      p_connection_id: connection.id,
    },
  );

  if (pendingError) throw pendingError;
  await guard.assertCurrent();

  if (!Array.isArray(pending)) {
    throw new Error('weight_pending_unavailable');
  }

  const { write: writePermission } =
    await getWeightPermissions(healthConnect, guard);

  if (!writePermission) {
    return {
      imported,
      exported,
      importFailed,
      writePermission,
      pending: pending.length > 0,
    };
  }

  for (const entry of pending as PendingHealthConnectWeight[]) {
    await guard.assertCurrent();

    const written = await writeHealthConnectWeight(
      healthConnect,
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
        p_provider: 'health_connect',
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
