import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const read = path =>
  readFileSync(new URL('../' + path, import.meta.url), 'utf8');

function compile(source) {
  return ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
}

function load(path, globals = {}) {
  const exports = {};
  vm.runInNewContext(compile(read(path)), {
    exports,
    AbortController,
    setTimeout,
    clearTimeout,
    ...globals,
  });
  return exports;
}

const config = load('lib/webUrl.ts', {
  process: {
    env: {
      EXPO_PUBLIC_WEB_URL: 'http://localhost:8080',
    },
  },
});

const supabase = {
  auth: {
    getUser: async () => ({
      error: null,
      data: { user: { id: 'test-owner' } },
    }),
  },
};

test('BUG-24: workout request uses configured localhost', async () => {
  const calls = [];

  const api = load('lib/aiWorkout.ts', {
    require(name) {
      if (name === './webUrl') return config;
      if (name === './supabase') return { supabase };
      throw new Error('Unexpected dependency: ' + name);
    },
    fetch: async (url, init) => {
      calls.push({ url, init });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id: 'test-workout',
          exercises: [],
        }),
      };
    },
  });

  const result = await api.generateAIWorkout('test-token', {
    durationMins: 10,
    equipment: 'none',
    focus: 'full_body',
  });

  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    'http://localhost:8080/api/generate-workout'
  );
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(
    calls[0].init.headers.Authorization,
    'Bearer test-token'
  );
  assert.equal(result.id, 'test-workout');
});

test('BUG-24: meal-plan request uses configured localhost', async () => {
  const source = read('screens/subscreens/MealPlannerScreen.tsx');

  assert.match(
    source,
    /import\s*\{\s*webUrl\s*\}\s*from\s*['"]\.\.\/\.\.\/lib\/webUrl['"]/
  );

  const declaration = source.match(
    /^const WEB_URL = webUrl;$/m
  );

  assert.ok(declaration, 'Missing shared URL declaration');

  const start = source.indexOf('const generate = useCallback(');
  const end = source.indexOf('const retryEntitlementCheck =', start);

  assert.ok(start >= 0 && end > start);

  const calls = [];
  const errors = [];
  const plans = [];
  const noop = () => {};

  const context = {
    webUrl: config.webUrl,
    useCallback: fn => fn,
    user: { id: 'test-owner' },
    session: { access_token: 'test-token' },
    mealPlannerAccess: true,
    isOffline: false,
    openLogin: noop,
    openPro: noop,
    showOfflineAction: noop,
    savedPlanRequest: { current: 0 },
    revealResults: { current: false },
    setError: value => errors.push(value),
    setGenerating: noop,
    setOpenFilter: noop,
    setResultsVersion: noop,
    setGeneratedPlan: value => plans.push(value),
    setGeneratedPlanUserId: noop,
    setSelectedDay: noop,
    Keyboard: { dismiss: noop },
    calorieTarget: 2000,
    dietaryPreference: 'none',
    preferences: '',
    mealsPerDay: 3,
    adults: 1,
    supabase,
    fetch: async (url, init) => {
      calls.push({ url, init });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          source: 'ai_generated',
          plan: [{ day: 1 }],
        }),
      };
    },
  };

  await vm.runInNewContext(
    compile(
      declaration[0] + '\n' +
      source.slice(start, end) + '\ngenerate();'
    ),
    context
  );

  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    'http://localhost:8080/api/generate-meal-plan'
  );
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(
    calls[0].init.headers.Authorization,
    'Bearer test-token'
  );
  assert.equal(plans.length, 1);
  assert.deepEqual(errors, [null]);
});


for (const phase of ['fetch', 'response body']) {
  test('BUG-04: workout timeout during ' + phase, async () => {
    const scheduled = [];
    const cleared = [];
    let requestSignal;

    const api = load('lib/aiWorkout.ts', {
      require(name) {
        if (name === './webUrl') return config;
        if (name === './supabase') return { supabase };
        throw new Error('Unexpected dependency: ' + name);
      },

      setTimeout(callback, delay) {
        scheduled.push(delay);
        return setTimeout(callback, 10);
      },

      clearTimeout(timer) {
        cleared.push(timer);
        clearTimeout(timer);
      },

      fetch: async (url, init) => {
        requestSignal = init.signal;
        assert.ok(requestSignal, 'Workout request must have an AbortSignal');

        const stall = () => new Promise((resolve, reject) => {
          if (requestSignal.aborted) {
            reject(new Error('Aborted'));
            return;
          }

          requestSignal.addEventListener(
            'abort',
            () => reject(new Error('Aborted')),
            { once: true }
          );
        });

        if (phase === 'fetch') return stall();

        return {
          ok: true,
          status: 200,
          json: stall,
        };
      },
    });

    await assert.rejects(
      api.generateAIWorkout('test-token', {
        durationMins: 20,
        equipment: 'none',
        focus: 'full_body',
      }),
      error => {
        assert.equal(error.name, 'WorkoutGenerationError');
        assert.equal(error.code, 'timeout');
        assert.match(error.message, /try again/i);
        return true;
      }
    );

    assert.deepEqual(scheduled, [40000]);
    assert.equal(requestSignal.aborted, true);
    assert.equal(cleared.length, 1);
  });
}
