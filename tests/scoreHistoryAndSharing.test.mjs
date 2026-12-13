import { readFileSync as readWebUrlSource } from 'node:fs';

function loadWebUrlFixture() {
  const exports = {};
  const code = ts.transpileModule(
    readWebUrlSource(new URL('../lib/webUrl.ts', import.meta.url), 'utf8'),
    { compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    }}
  ).outputText;

  vm.runInNewContext(code, {
    exports,
    process: { env: { EXPO_PUBLIC_WEB_URL: "https://www.dadhealth.co.uk" } },
  });

  return exports;
}

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const V4 = 'daily_health_70_30_95_v4';

async function loadModule(path, mocks = {}, globals = {}) {
  const source = await readFile(
    new URL(`../${path}`, import.meta.url),
    'utf8'
  );

  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });

  const module = { exports: {} };

  vm.runInNewContext(outputText, {
    module,
    exports: module.exports,
    require(name) {if (name === './webUrl' || name === '../lib/webUrl' || name === '../../lib/webUrl') return loadWebUrlFixture();
      if (!(name in mocks)) {
        throw new Error(`Unexpected import: ${name}`);
      }
      return mocks[name];
    },
    process: { env: {} },
    AbortController,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    ...globals,
  });

  return module.exports;
}

function session(id) {
  return {
    data: {
      session: id ? {
        user: { id },
        access_token: `token-${id}`,
      } : null,
    },
    error: null,
  };
}

async function insightFixture(initialOwner = 'A') {
  let owner = initialOwner;
  let fetchCount = 0;
  let authorization;
  let afterFetch = () => {};

  const payload = {
    points: [{ total_score: 67 }],
    historicalPoints: [{ total_score: 90 }],
    latestModelVersion: V4,
  };

  const { fetchProInsight } = await loadModule(
    'lib/proInsights.ts',
    {
      './supabase': {
        supabase: {
          auth: {
            getSession: async () => session(owner),
          },
        },
      },
    },
    {
      fetch: async (_url, options) => {
        fetchCount++;
        authorization = options.headers.Authorization;

        return {
          ok: true,
          json: async () => {
            afterFetch();
            return payload;
          },
        };
      },
    }
  );

  return {
    fetchProInsight,
    payload,
    get fetchCount() { return fetchCount; },
    get authorization() { return authorization; },
    setOwner(id) { owner = id; },
    afterFetch(fn) { afterFetch = fn; },
  };
}

test('History returns current and legacy points to the correct owner', async () => {
  const f = await insightFixture();

  const result = await f.fetchProInsight(
    'score-history', undefined, 'A'
  );

  assert.equal(result, f.payload);
  assert.equal(f.authorization, 'Bearer token-A');
  assert.equal(f.fetchCount, 1);
});

test('History rejects a different account before making a request', async () => {
  const f = await insightFixture('B');

  await assert.rejects(
    f.fetchProInsight('score-history', undefined, 'A'),
    /Account changed/
  );

  assert.equal(f.fetchCount, 0);
});

test('History rejects an account switch during the response', async () => {
  const f = await insightFixture();

  f.afterFetch(() => f.setOwner('B'));

  await assert.rejects(
    f.fetchProInsight('score-history', undefined, 'A'),
    /Account changed/
  );
});

test('History rejects sign-out during the response', async () => {
  const f = await insightFixture();

  f.afterFetch(() => f.setOwner(null));

  await assert.rejects(
    f.fetchProInsight('score-history', undefined, 'A'),
    /Account changed/
  );
});

test('Existing Pro insight callers remain backward compatible', async () => {
  const f = await insightFixture();

  const result = await f.fetchProInsight('monthly-report');

  assert.equal(result, f.payload);
  assert.equal(f.fetchCount, 1);
});

test('History hook retains owner and offline visibility guards', async () => {
  const source = await readFile(
    new URL('../hooks/useDadScoreHistory.ts', import.meta.url),
    'utf8'
  );

  assert.match(source, /state\.owner === userId/);
  assert.match(source, /userId && !isOffline/);
  assert.match(source, /points: current \? state\.points : \[\]/);
  assert.match(source, /historicalPoints: current \? state\.historicalPoints : \[\]/);
  assert.match(source, /if \(!active\) return/);
  assert.match(source, /'score-history', undefined, userId/);
});

async function sharingFixture(options = {}) {
  const captured = {
    html: '',
    messages: [],
    sharedFiles: [],
  };

  const presentation = await loadModule(
    'lib/scorePresentation.ts'
  );

  const { shareDadHealthReport } = await loadModule(
    'lib/reportSharing.ts',
    {
      './scorePresentation': presentation,
      'react-native': {
        Share: {
          share: async ({ message }) => {
            if (options.shareFails) {
              throw new Error('Share failed');
            }

            captured.messages.push(message);
          },
        },
      },
      'expo-print': {
        printToFileAsync: async ({ html }) => {
          captured.html = html;

          if (options.printFails) {
            throw new Error('Print failed');
          }

          return { uri: 'file:///test-report.pdf' };
        },
      },
      'expo-sharing': {
        isAvailableAsync: async () => options.pdfAvailable !== false,
        shareAsync: async (uri) => {
          captured.sharedFiles.push(uri);
        },
      },
    }
  );

  return { captured, shareDadHealthReport };
}

const proReport = {
  workouts: 5,
  journal: 4,
  dadDates: 3,
  avgSleep: 7.5,
  streak: 7,
  avgMood: 'Good',
};

test('V4 monthly PDF uses the 95-point maximum', async () => {
  const f = await sharingFixture();

  const result = await f.shareDadHealthReport(
    'December', 95, proReport, V4
  );

  assert.equal(result, 'Report ready.');
  assert.match(f.captured.html, /95<span[^>]*> \/ 95<\/span>/);
  assert.match(f.captured.html, /Workouts/);
  assert.match(f.captured.html, /7\.5h/);
  assert.equal(f.captured.sharedFiles.length, 1);
});

test('Legacy monthly PDF retains the 100-point maximum', async () => {
  const f = await sharingFixture();

  await f.shareDadHealthReport('November', 90, proReport);

  assert.match(f.captured.html, /90<span[^>]*> \/ 100<\/span>/);
});

test('Free monthly PDF does not contain Pro report details', async () => {
  const f = await sharingFixture();

  await f.shareDadHealthReport('December', 67, null, V4);

  assert.match(f.captured.html, /67<span[^>]*> \/ 95<\/span>/);
  assert.doesNotMatch(f.captured.html, /Workouts|Journal entries|Average sleep|Dad dates|Day streak|Average mood/);
});

test('V4 text sharing fallback preserves the correct denominator', async () => {
  const f = await sharingFixture({ pdfAvailable: false });

  const result = await f.shareDadHealthReport(
    'December', 67, proReport, V4
  );

  assert.equal(result, 'Report shared.');
  assert.match(f.captured.messages[0], /67\/95/);
  assert.match(f.captured.messages[0], /Workouts/);
});

test('Legacy text fallback preserves 100 and Free access', async () => {
  const f = await sharingFixture({ printFails: true });

  const result = await f.shareDadHealthReport(
    'November', 90, null
  );

  assert.equal(result, 'Report shared.');
  assert.match(f.captured.messages[0], /90\/100/);
  assert.doesNotMatch(f.captured.messages[0], /Workouts|Journal entries|Average sleep/);
});

test('Failed PDF and text sharing return a friendly error', async () => {
  const f = await sharingFixture({
    printFails: true,
    shareFails: true,
  });

  const result = await f.shareDadHealthReport(
    'December', 67, null, V4
  );

  assert.equal(
    result,
    'We could not share your report. Please try again.'
  );
});
