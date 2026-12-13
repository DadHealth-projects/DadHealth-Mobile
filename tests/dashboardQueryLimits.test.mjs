import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(
  new URL('../hooks/useDashboard.ts', import.meta.url),
  'utf8'
);

test('BUG-17: dashboard no longer requests global dad count', () => {
  assert.doesNotMatch(source, /dadsCount/);
  assert.doesNotMatch(source, /from\('user_profile'\)\.select\('id', \{ count: 'exact'/);
});

test('BUG-17: unused meal plan payload is removed', () => {
  assert.doesNotMatch(source, /from\('meal_plans'\)/);
});

test('BUG-17: dashboard previews are bounded', () => {
  assert.match(source, /\.is\('user_id', null\)\.order\('id', \{ ascending: true \}\)\.limit\(3\)/);
  assert.match(source, /from\('reminders'\)[^\n]+\.limit\(5\)/);
});

function harness(total, failOffset = -1) {
  const calls = [];
  const rows = Array.from({ length: total }, (_, id) => ({ id }));
  const supabase = {
    from(table) {
      assert.equal(table, 'dad_dates');
      return {
        select(columns, options) {
          assert.equal(options.count, 'exact');
          return this;
        },
        eq(column, value) {
          assert.equal(value, column === 'user_id' ? 'test-owner' : 'ai_search');
          return this;
        },
        order() { return this; },
        async range(start, end) {
          calls.push([start, end]);
          if (start === failOffset) {
            return { data: null, count: null, error: { message: 'Read failed' } };
          }
          return {
            data: rows.slice(start, end + 1),
            count: total,
            error: null
          };
        }
      };
    }
  };

  const helper = source.slice(
    source.indexOf('const SAVED_DAD_DATES_PAGE_SIZE'),
    source.indexOf('async function fetchDashboard(userId')
  ).replace('(userId: string)', '(userId)')
   .replace('(offset: number)', '(offset)');

  const fetch = vm.runInNewContext(
    helper + '\nfetchSavedDadDates;',
    { supabase }
  );

  return { fetch, calls };
}

test('BUG-17: 125 bookmarks remain available across bounded pages', async () => {
  const { fetch, calls } = harness(125);
  const result = await fetch('test-owner');

  assert.equal(result.data.length, 125);
  assert.equal(result.count, 125);
  assert.deepEqual(calls, [[0, 49], [50, 99], [100, 149]]);
});

test('BUG-17: empty saved collection remains empty', async () => {
  const { fetch, calls } = harness(0);
  const result = await fetch('test-owner');

  assert.equal(result.data.length, 0);
  assert.equal(result.count, 0);
  assert.equal(calls.length, 1);
});

test('BUG-17: failed later page does not return partial success', async () => {
  const { fetch } = harness(125, 50);
  const result = await fetch('test-owner');

  assert.ok(result.error);
  assert.equal(result.data, null);
});
