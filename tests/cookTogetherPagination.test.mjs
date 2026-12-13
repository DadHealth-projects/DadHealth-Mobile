import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';

const hook = readFileSync(
  new URL('../hooks/useCookTogetherRecipes.ts', import.meta.url),
  'utf8'
);

const screen = readFileSync(
  new URL('../screens/subscreens/CookTogetherScreen.tsx', import.meta.url),
  'utf8'
);

function harness() {
  const calls = [];
  const rows = Array.from({ length: 45 }, (_, i) => ({
    id: String(i + 1),
    title: `Recipe ${i + 1}`,
    cook_together: true,
    difficulty: i % 2 === 0 ? 'easy' : 'medium',
    prep_mins: i + 1,
    ingredients: ['Test ingredient'],
    steps: [{ instruction: 'Test instruction' }]
  }));

  const supabase = {
    from(table) {
      assert.equal(table, 'recipes');
      let selected = [...rows];
      let columns;
      const project = row => columns === '*' ? row :
        Object.fromEntries(columns.split(',').map(key => [key, row[key]]));

      return {
        select(value) {
          columns = value;
          calls.push(['select', value]);
          return this;
        },
        eq(key, value) {
          selected = selected.filter(row => row[key] === value);
          calls.push(['eq', key, value]);
          return this;
        },
        lte(key, value) {
          selected = selected.filter(row => row[key] <= value);
          return this;
        },
        order() { return this; },
        async range(start, end) {
          calls.push(['range', start, end]);
          return {
            data: selected.slice(start, end + 1).map(project),
            count: selected.length,
            error: null
          };
        },
        async maybeSingle() {
          return {
            data: selected[0] ? project(selected[0]) : null,
            error: null
          };
        },
        async single() {
          return this.maybeSingle();
        }
      };
    }
  };

  const start = hook.indexOf('export const RECIPE_PAGE_SIZE');
  const end = hook.indexOf('function mapRecipeSummary', start);

  assert.ok(start >= 0 && end > start);

  const code = stripTypeScriptTypes(
    hook.slice(start, end).replace(/\bexport\s+/g, '')
  );

  const api = vm.runInNewContext(
    code + '\n({ fetchRecipePage, fetchWeeklyRecipe, fetchRecipeDetails });',
    { supabase }
  );

  return { ...api, calls };
}

test('BUG-18: first page contains only 20 recipe summaries', async () => {
  const h = harness();
  const result = await h.fetchRecipePage({
    difficulty: 'all', maxMins: 'all'
  });

  assert.equal(result.data.length, 20);
  assert.equal(result.count, 45);
  assert.equal('ingredients' in result.data[0], false);
  assert.equal('steps' in result.data[0], false);
  assert.deepEqual(h.calls.find(c => c[0] === 'range'), ['range', 0, 19]);
});

test('BUG-18: all 45 recipes are accessible across three pages', async () => {
  const h = harness();
  const filters = { difficulty: 'all', maxMins: 'all' };
  const pages = await Promise.all(
    [0, 20, 40].map(offset => h.fetchRecipePage(filters, offset))
  );

  assert.equal(pages[0].data.length, 20);
  assert.equal(pages[1].data.length, 20);
  assert.equal(pages[2].data.length, 5);
  assert.equal(new Set(pages.flatMap(p => p.data.map(r => r.id))).size, 45);
});

test('BUG-18: filters apply before pagination', async () => {
  const h = harness();
  const result = await h.fetchRecipePage({
    difficulty: 'medium', maxMins: 15
  });

  assert.equal(result.count, 7);
  assert.ok(result.data.every(r =>
    r.difficulty === 'medium' && r.prep_mins <= 15
  ));
});

test('BUG-18: assigned recipe outside first page remains available', async () => {
  const h = harness();
  const result = await h.fetchWeeklyRecipe('45');

  assert.equal(result.data.id, '45');
  assert.equal('steps' in result.data, false);
  assert.equal(h.calls.some(c => c[0] === 'range'), false);
});

test('BUG-18: opening one recipe fetches its full details', async () => {
  const h = harness();
  const result = await h.fetchRecipeDetails('45');

  assert.equal(result.data.id, '45');
  assert.equal(result.data.ingredients.length, 1);
  assert.equal(result.data.steps.length, 1);
  assert.ok(h.calls.some(c => c[0] === 'eq' && c[1] === 'id' && c[2] === '45'));
});

test('BUG-18: screen connects pagination and on-demand recipe details', () => {
  assert.match(screen, /recipeData\.loadMore\(\)/);
  assert.match(screen, /await loadRecipeDetails\(recipeId\)/);
  assert.match(screen, /loading=\{openingId === recipe\.id\}/);
  assert.match(hook, /if \(!valid\(\)\) return/);
  assert.match(hook, /pageLock\.current/);
});
