import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(
  new URL('../lib/crashReporting.js', import.meta.url),
  'utf8'
).replace(
  "import * as Sentry from '@sentry/react-native';",
  ''
).replace(/export function /g, 'function ');

function harness({ dev = false, enabled = 'true', dsn = 'https://example.invalid/1', fail = false } = {}) {
  const calls = [];
  const context = vm.createContext({
    __DEV__: dev,
    process: {
      env: {
        EXPO_PUBLIC_CRASH_REPORTING_ENABLED: enabled,
        EXPO_PUBLIC_SENTRY_DSN: dsn,
      },
    },
    require(name) {
      assert.equal(name, '@sentry/react-native');
      return context.Sentry;
    },
    Sentry: {
      init(options) {
        if (fail) throw new Error('SDK unavailable');
        calls.push(options);
      },
    },
  });

  vm.runInContext(source, context);

  return {
    calls,
    initialize: context.initializeCrashReporting,
    sanitize: context.sanitizeCrashEvent,
  };
}

test('development never initializes crash reporting', () => {
  const h = harness({ dev: true });
  assert.equal(h.initialize(), false);
  assert.equal(h.calls.length, 0);
});

test('disabled reporting never initializes', () => {
  const h = harness({ enabled: 'false' });
  assert.equal(h.initialize(), false);
  assert.equal(h.calls.length, 0);
});

test('missing DSN never initializes', () => {
  const h = harness({ dsn: '' });
  assert.equal(h.initialize(), false);
  assert.equal(h.calls.length, 0);
});

test('production initializes with privacy controls', () => {
  const h = harness();
  assert.equal(h.initialize(), true);
  assert.equal(h.calls.length, 1);

  const options = h.calls[0];

  for (const key of [
    'sendDefaultPii',
    'enableAutoSessionTracking',
    'enableAutoPerformanceTracing',
    'enableAutoBreadcrumbTracking',
    'enableCaptureFailedRequests',
    'enableLogs',
    'attachScreenshot',
    'attachViewHierarchy',
  ]) {
    assert.equal(options[key], false, key);
  }

  assert.equal(options.enableNativeCrashHandling, true);
  assert.equal(options.tracesSampleRate, 0);
  assert.equal(options.replaysSessionSampleRate, 0);
  assert.equal(options.replaysOnErrorSampleRate, 0);
  assert.equal(options.beforeBreadcrumb({}), null);
});

test('private and unexpected event fields are removed', () => {
  const h = harness();
  const marker = 'SYNTHETIC_PRIVATE_CONTENT';

  const result = h.sanitize({
    event_id: 'test-event',
    user: { email: marker },
    request: { data: marker },
    extra: { health: marker },
    contexts: { checkIn: marker },
    breadcrumbs: [{ message: marker }],
    tags: { account: marker },
    message: marker,
    unexpectedField: marker,
    exception: {
      values: [{
        type: marker,
        value: marker,
        stacktrace: {
          frames: [{
            filename: 'index.js',
            lineno: 10,
            vars: { private: marker },
            context_line: marker,
          }],
        },
      }],
    },
  });

  assert.equal(JSON.stringify(result).includes(marker), false);
  assert.equal(result.event_id, 'test-event');
  assert.equal(
    result.exception.values[0].stacktrace.frames[0].filename,
    'index.js'
  );
});

test('SDK initialization failure does not prevent app startup', () => {
  const h = harness({ fail: true });
  assert.equal(h.initialize(), false);
});
