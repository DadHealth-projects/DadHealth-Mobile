import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('Health Permissions uses production Apple Health copy', async () => {
  const screen = await readFile(
    new URL('screens/subscreens/HealthPermissionsScreen.tsx', root),
    'utf8',
  );
  const hook = await readFile(new URL('hooks/useAppleHealth.ts', root), 'utf8');
  const clientCopy = `${screen}\n${hook}`;

  for (const expected of [
    'Apple Health',
    'Linked',
    'You control which health data Dad Health can access',
    'Unable to connect',
    'Unable to sync',
    'is not available on this device.',
  ]) {
    assert.ok(screen.includes(expected), `Missing production copy: ${expected}`);
  }

  for (const internalTerm of [
    'TestFlight',
    'Expo Go',
    'development build',
    'production build',
    'app build',
    'HealthKit',
    'missing capability',
  ]) {
    assert.equal(clientCopy.includes(internalTerm), false, `Client copy contains: ${internalTerm}`);
  }
});

test('Health Permissions lists the three in-scope data rows', async () => {
  const screen = await readFile(
    new URL('screens/subscreens/HealthPermissionsScreen.tsx', root),
    'utf8',
  );

  for (const row of ['Steps', 'Workouts', 'Sleep']) {
    assert.ok(screen.includes(row), `Missing health data row: ${row}`);
  }
  assert.equal(screen.includes('Resting heart rate'), false, 'resting heart rate is out of scope');
  assert.equal(screen.includes('Apple Exercise Time'), false, 'workouts use recorded durations');
});

test('Health Permissions uses production Health Connect copy on Android', async () => {
  const [screen, hook] = await Promise.all([
    readFile(new URL('screens/subscreens/HealthPermissionsScreen.tsx', root), 'utf8'),
    readFile(new URL('hooks/useHealthConnect.ts', root), 'utf8'),
  ]);
  const clientCopy = `${screen}\n${hook}`;

  for (const expected of [
    'Health Connect',
    'Connected',
    'Partial access',
    'Update Health Connect to continue.',
    'Only permitted health data will sync.',
  ]) {
    assert.ok(screen.includes(expected), `Missing Health Connect copy: ${expected}`);
  }
});


test('Health Permissions explains partial Android access', async () => {
  const screen = await readFile(
    new URL('screens/subscreens/HealthPermissionsScreen.tsx', root),
    'utf8'
  );

  assert.ok(screen.includes('Partial access'));
  assert.ok(screen.includes('Only permitted health data will sync.'));
  assert.ok(!screen.includes('Available health data synced.'));
  assert.ok(screen.includes('Only permitted health data will sync.'));
  assert.ok(screen.includes("health.authorization === 'partial'"));
});

test('Health Permissions does not claim unconfirmed complete sync', async () => {
  const screen = await readFile(
    new URL('screens/subscreens/HealthPermissionsScreen.tsx', root),
    'utf8'
  );

  assert.match(screen, /if \(\(!result\s*\|\| result\.weightSyncFailed\s*\|\| result\.weight\?\.importFailed\s*\|\| result\.weight\?\.exportConflict\s*\|\| \(!result\.syncedAt && !result\.weight\)\s*\) && screenActive\.current\)/);
  assert.ok(screen.includes('Alert.alert('));
  assert.ok(screen.includes('Unable to sync'));
  assert.ok(screen.includes('Try again'));
  assert.ok(!screen.includes('<InlineFormError'));
});

test('Health Permissions keeps disconnect available for linked accounts', async () => {
  const screen = await readFile(
    new URL('screens/subscreens/HealthPermissionsScreen.tsx', root),
    'utf8'
  );

  assert.ok(screen.includes('const linked = Boolean(health.integration)'));
  assert.match(
    screen,
    /\{linked \? \([\s\S]*?onPress=\{\(\) => void disconnect\(\)\}/
  );
  assert.ok(screen.includes('Your saved data is kept.'));
});

test('Health hooks explain incomplete reads and refresh connection state', async () => {
  for (const provider of ['AppleHealth', 'HealthConnect']) {
    const hook = await readFile(
      new URL(`hooks/use${provider}.ts`, root),
      'utf8'
    );

    const matches = [...hook.matchAll(
      /caughtError\.message === 'health_read_incomplete'\) \{([\s\S]*?)return null;\s*\}/g
    )];

    assert.equal(matches.length, 2);

    for (const match of matches) {
      assert.ok(match[1].includes('await refresh()'));
      assert.ok(match[1].includes('owner.current !== userId'));
      assert.ok(match[1].includes('Available data may have been saved.'));
    }
  }
});

test('Health Permissions labels the last successful sync accurately', async () => {
  const screen = await readFile(
    new URL('screens/subscreens/HealthPermissionsScreen.tsx', root),
    'utf8'
  );

  assert.ok(screen.includes('Last synced'));
  assert.ok(screen.includes('Not yet synced'));
});


test('Health Permissions isolates screen state by account', async () => {
  const screen = await readFile(
    new URL('screens/subscreens/HealthPermissionsScreen.tsx', root),
    'utf8'
  );

  assert.ok(screen.includes(
    "key={user?.id ?? 'guest'}"
  ));
});

test('Health hooks guard stale refreshes and overlapping operations', async () => {
  for (const provider of ['AppleHealth', 'HealthConnect']) {
    const hook = await readFile(
      new URL(`hooks/use${provider}.ts`, root),
      'utf8'
    );

    assert.ok(hook.includes('mounted.current = false'));
    assert.ok(hook.includes('request !== refreshRequest.current'));
    assert.ok(hook.includes('request === refreshRequest.current'));
    assert.equal(
      (hook.match(/operation.current = true/g) ?? []).length,
      3
    );
    assert.equal(
      (hook.match(/operation.current = false/g) ?? []).length,
      3
    );
    assert.ok(hook.includes(
      'if (!mounted.current || owner.current !== userId) return false;'
    ));
  }
});

test('Health Connect retains saved link lookup when native capability is unsupported', async () => {
  const hook = await readFile(
    new URL('hooks/useHealthConnect.ts', root),
    'utf8'
  );

  assert.ok(!hook.includes(
    "if (!userId || nextCapability === 'unsupported')"
  ));
  assert.ok(hook.includes('getHealthConnectIntegration(userId)'));
  assert.ok(hook.includes("nextCapability === 'available'"));
});

test('Android connection captures session before native initialization', async () => {
  const source = await readFile(
    new URL('lib/healthConnect.ts', root),
    'utf8'
  );

  const start = source.indexOf(
    'export async function connectHealthConnect('
  );
  const end = source.indexOf(
    'export async function syncHealthConnect(',
    start
  );

  assert.ok(start >= 0 && end > start);

  const connection = source.slice(start, end);
  const transport = connection.indexOf('await healthTransport(userId)');
  const initialize = connection.indexOf('await initializeAvailableHealthConnect()');
  const guard = connection.indexOf('await guard.assertCurrent()');
  const permission = connection.indexOf('await healthConnect.requestPermission');

  assert.ok(transport >= 0);
  assert.ok(initialize > transport);
  assert.ok(guard > initialize);
  assert.ok(permission > guard);
});
