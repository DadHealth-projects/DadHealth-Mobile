import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(
  new URL('../screens/subscreens/MealPlannerScreen.tsx', import.meta.url),
  'utf8'
);

const start = source.indexOf('const generate = useCallback(');
const end = source.indexOf('const retryEntitlementCheck =', start);

assert.ok(start >= 0 && end > start);

const handler = stripTypeScriptTypes(
  source.slice(start, end)
);

const existingPlan = {
  id: 'existing-plan',
  source: 'ai_generated',
  plan: [{ day: 'Day 1', meals: {} }],
};

const newPlan = {
  id: 'new-plan',
  source: 'ai_generated',
  plan: [{
    day: 'Day 1',
    meals: { lunch: { name: 'Synthetic test meal' } },
  }],
};

const unavailableMessage =
  'Meal planner is temporarily unavailable. Please try again later.';

const genericMessage =
  'We could not generate your meal plan. Please try again.';

async function execute(options = {}) {
  const state = {
    plan: existingPlan,
    owner: 'test-user',
    selectedDay: 2,
    generating: false,
    loadingTransitions: [],
    error: null,
    resultsVersion: 0,
    openFilter: 'diet',
    requests: 0,
    dismissals: 0,
  };

  const revealResults = { current: false };
  const savedPlanRequest = { current: 0 };

  const context = {
    useCallback: callback => callback,
    user: { id: 'test-user' },
    session: { access_token: 'synthetic-token' },
    mealPlannerAccess: true,
    isOffline: false,
    calorieTarget: 2200,
    mealsPerDay: 4,
    adults: 1,
    dietaryPreference: 'none',
    preferences: 'Synthetic preference',
    WEB_URL: 'https://fixture.invalid',
    revealResults,
    savedPlanRequest,

    openLogin: () => assert.fail('Unexpected login'),
    openPro: () => assert.fail('Unexpected paywall'),
    showOfflineAction: () => assert.fail('Unexpected offline action'),

    setError: value => { state.error = value; },
    setGenerating: value => {
      state.generating = value;
      state.loadingTransitions.push(value);
    },
    setGeneratedPlan: value => { state.plan = value; },
    setGeneratedPlanUserId: value => { state.owner = value; },
    setSelectedDay: value => { state.selectedDay = value; },
    setOpenFilter: value => { state.openFilter = value; },
    setResultsVersion: update => {
      state.resultsVersion = update(state.resultsVersion);
    },

    Keyboard: {
      dismiss() { state.dismissals++; },
    },

    supabase: {
      auth: {
        async getUser() {
          return {
            data: { user: { id: 'test-user' } },
            error: null,
          };
        },
      },
    },

    async fetch(url, request) {
      state.requests++;
      assert.equal(
        url,
        'https://fixture.invalid/api/generate-meal-plan'
      );
      assert.equal(request.method, 'POST');
      assert.equal(
        request.headers.Authorization,
        'Bearer synthetic-token'
      );

      if (options.networkError) {
        throw new Error('Synthetic network failure');
      }

      return {
        status: options.status ?? 200,
        ok: (options.status ?? 200) < 300,
        async json() {
          if (options.invalidJson) {
            throw new SyntaxError('Invalid JSON');
          }
          return options.payload;
        },
      };
    },
  };

  await vm.runInNewContext(
    handler + '\ngenerate();',
    context
  );

  return { state, revealResults, savedPlanRequest };
}

function assertFailed(result, message) {
  const { state, revealResults, savedPlanRequest } = result;

  assert.equal(state.error, message);
  assert.equal(state.plan, existingPlan);
  assert.equal(state.owner, 'test-user');
  assert.equal(state.selectedDay, 2);
  assert.equal(state.generating, false);
  assert.deepEqual(state.loadingTransitions, [true, false]);
  assert.equal(state.resultsVersion, 0);
  assert.equal(state.dismissals, 0);
  assert.equal(state.openFilter, 'diet');
  assert.equal(state.requests, 1);
  assert.equal(revealResults.current, false);
  assert.equal(savedPlanRequest.current, 1);
}

test('Provider unavailable preserves existing genuine plan', async () => {
  assertFailed(
    await execute({
      status: 503,
      payload: { code: 'provider_unavailable' },
    }),
    unavailableMessage
  );
});

test('Legacy HTTP 200 fallback is rejected', async () => {
  assertFailed(
    await execute({
      payload: { ...newPlan, source: 'fallback' },
    }),
    unavailableMessage
  );
});

test('Genuine AI plan replaces the previous plan', async () => {
  const { state, revealResults } = await execute({
    payload: newPlan,
  });

  assert.equal(state.plan, newPlan);
  assert.equal(state.owner, 'test-user');
  assert.equal(state.selectedDay, 0);
  assert.equal(state.error, null);
  assert.equal(state.generating, false);
  assert.deepEqual(state.loadingTransitions, [true, false]);
  assert.equal(state.resultsVersion, 1);
  assert.equal(state.dismissals, 1);
  assert.equal(state.openFilter, null);
  assert.equal(state.requests, 1);
  assert.equal(revealResults.current, true);
});

test('Empty generated plan is rejected', async () => {
  assertFailed(
    await execute({
      payload: { ...newPlan, plan: [] },
    }),
    genericMessage
  );
});

test('Missing source is rejected', async () => {
  assertFailed(
    await execute({
      payload: { ...newPlan, source: undefined },
    }),
    genericMessage
  );
});

test('Unexpected HTTP failure preserves previous plan', async () => {
  assertFailed(
    await execute({
      status: 500,
      payload: { error: 'Internal failure' },
    }),
    genericMessage
  );
});

test('Network failure preserves previous plan', async () => {
  assertFailed(
    await execute({ networkError: true }),
    genericMessage
  );
});

test('Invalid JSON preserves previous plan', async () => {
  assertFailed(
    await execute({ invalidJson: true }),
    genericMessage
  );
});


test('BUG-12: hourly rate limit preserves the saved meal plan', async () => {
  assertFailed(
    await execute({
      status: 429,
      payload: { code: 'rate_limited' }
    }),
    'You have reached your hourly meal plan limit. Please wait and try again.'
  );
});


test('BUG-06: preferences input is limited to 300 characters', () => {
  const input = source.match(/<TextInput\s+value=\{preferences\}[\s\S]*?\/>/);
  assert.ok(input, 'Preferences input not found');
  assert.match(input[0], /maxLength=\{300\}/);
});


test('BUG-06: meal dropdown matches backend limits', () => {
  assert.ok(source.includes('const MEALS = [2, 3, 4, 5] as const;'));
});
