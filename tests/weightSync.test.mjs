import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const id = '00000000-0000-4000-8000-000000000001';
const key = 'dadhealth-weight:' + id;
const date = '2026-01-01T12:00:00.000Z';
const row = { id, user_id: 'a', source: 'manual', revision: 1,
  weight_kg: 75, logged_at: date, deleted_at: null };
const removed = { ...row, revision: 3, weight_kg: null, logged_at: null, deleted_at: date };

for (const apple of [true, false]) {
  const provider = apple ? 'apple_health' : 'health_connect';
  const file = apple ? 'appleHealthWeight' : 'healthConnectWeight';
  const js = ts.transpileModule(readFileSync(new URL('../lib/' + file + '.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;

  function setup() {
    const h = { owner: 'a', allowed: true, writes: [], deletes: [], acks: [], ack: true };
    const guard = { userId: 'a', async assertCurrent() {
      if (h.owner !== 'a') throw Error('account changed');
    }};
    const client = {
      from() { return this; }, select() { return this; }, eq() { return this; },
      async maybeSingle() { return { data: { id: 'link' } }; },
      async rpc(name, args) {
        assert.equal(args.p_provider, provider);
        assert.equal(args.p_connection_id, 'link');
        if (name === 'get_pending_weight_sync') return { data: [h.entry] };
        assert.equal(name, 'acknowledge_weight_sync');
        h.acks.push([args.p_id, args.p_revision]);
        if (h.lost) throw Error('offline');
        return { data: h.ack };
      },
    };
    const api = {};
    Function('exports', 'require', js)(api, name => {
      assert.equal(name, './healthTransport');
      return { healthTransport: async () => ({ guard, client }) };
    });
    async function remove(...args) {
      h.deletes.push(args);
      if (h.fail) throw Error('native failure');
      if (h.switchOwner) h.owner = 'b';
      return apple ? h.count ?? 1 : true;
    }
    const native = apple ? {
      AuthorizationStatus: { sharingAuthorized: 2 },
      authorizationStatusFor: () => h.allowed ? 2 : 1,
      queryQuantitySamples: async () => [],
      async saveQuantitySample(type, unit, kg, start, end, meta) {
        h.writes.push([meta.HKSyncIdentifier, meta.HKSyncVersion, kg]);
        return true;
      },
      deleteObjects: remove,
    } : {
      getGrantedPermissions: async () => h.allowed ? [{ recordType: 'Weight', accessType: 'write' }] : [],
      async insertRecords([r]) {
        h.writes.push([r.metadata.clientRecordId, r.metadata.clientRecordVersion, r.weight.value]);
        return ['native-id'];
      },
      deleteRecordsByUuids: remove,
    };
    const sync = apple ? api.syncAppleWeights : api.syncHealthConnectWeights;
    h.run = entry => { h.entry = entry; return sync(native, 'a'); };
    return h;
  }

  test(provider + ' edits reuse one ID and delete targets only that ID', async () => {
    const h = setup();
    await h.run(row);
    await h.run({ ...row, revision: 2, weight_kg: 74 });
    await h.run(removed);
    assert.deepEqual(h.writes, [[key, 1, 75], [key, 2, 74]]);
    assert.deepEqual(h.deletes, [apple ? ['HKQuantityTypeIdentifierBodyMass',
      { metadata: { withMetadataKey: 'HKSyncIdentifier', operatorType: 4, value: key } }]
      : ['Weight', [], [key]]]);
    assert.deepEqual(h.acks, [[id, 1], [id, 2], [id, 3]]);
  });

  test(provider + ' refuses foreign, imported and unidentified entries', async () => {
    const h = setup();
    for (const entry of [row, removed]) {
      for (const patch of [{ user_id: 'b' }, { source: 'apple_health' },
        { source: 'health_connect' }, { id: null }, { revision: 0 }]) {
        await assert.rejects(h.run({ ...entry, ...patch }), /invalid_native_weight_entry/);
      }
    }
    assert.deepEqual([h.writes, h.deletes, h.acks], [[], [], []]);
  });

  test(provider + ' denied permission and native errors allow safe retry', async () => {
    const h = setup();
    h.allowed = false;
    assert.equal((await h.run(removed)).pending, true);
    assert.equal(h.deletes.length, 0);
    h.allowed = true;
    h.fail = true;
    await assert.rejects(h.run(removed), /native failure/);
    assert.deepEqual(h.acks, []);
    h.fail = false;
    await h.run(removed);
    assert.deepEqual(h.deletes[0], h.deletes[1]);
    assert.deepEqual(h.acks, [[id, 3]]);
  });

  test(provider + ' account switch during deletion prevents acknowledgement', async () => {
    const h = setup();
    h.switchOwner = true;
    await assert.rejects(h.run(removed), /account changed/);
    assert.deepEqual(h.acks, []);
  });

  test(provider + ' retries the same deletion after a lost acknowledgement', async () => {
    const h = setup();
    h.lost = true;
    await assert.rejects(h.run(removed), /offline/);
    h.lost = false;
    h.count = 0;
    const result = await h.run(removed);
    assert.equal(result.pending, false);
    assert.equal(result.exported, 1);
    assert.deepEqual(h.deletes[0], h.deletes[1]);
    assert.deepEqual(h.acks, [[id, 3], [id, 3]]);
  });

  test(provider + ' stale acknowledgement leaves the change pending', async () => {
    const h = setup();
    h.ack = false;
    const result = await h.run(removed);
    assert.equal(result.pending, true);
    assert.equal(result.exported, 0);
    assert.equal(result.exportConflict, true);
  });
}
