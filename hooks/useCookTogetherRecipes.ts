import { useContentWeek } from './useContentWeek';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useNetworkStatus } from '../contexts/NetworkContext';
import { trackEvent } from '../lib/analytics';
import { supabase } from '../lib/supabase';
import { markDashboardStale } from '../lib/dashboardFreshness';

export type RecipeDifficulty = 'easy' | 'medium';
export type RecipeStep = { title?: string; instruction: string; kid_instruction?: string };
export type CookTogetherRecipe = {
  id: string;
  title: string;
  description: string | null;
  difficulty: RecipeDifficulty;
  age_min: number;
  prep_mins: number;
  ingredients: string[];
  steps: RecipeStep[];
  image_url: string | null;
};
type WeeklyRecipeAssignmentRow = { recipe_id: string; week_start: string };

type Filters = { difficulty: 'all' | RecipeDifficulty; maxMins: 'all' | number };

function strings(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function steps(value: unknown): RecipeStep[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (typeof item === 'string') return [{ instruction: item }];
    if (!item || typeof item !== 'object') return [];
    const row = item as Record<string, unknown>;
    if (typeof row.instruction !== 'string' || !row.instruction) return [];
    return [{
      instruction: row.instruction,
      title: typeof row.title === 'string' ? row.title : undefined,
      kid_instruction: typeof row.kid_instruction === 'string' ? row.kid_instruction : undefined,
    }];
  });
}


export const RECIPE_PAGE_SIZE = 20;

const RECIPE_SUMMARY_COLUMNS =
  'id,title,description,difficulty,age_min,prep_mins,image_url';

export type CookTogetherRecipeSummary = Omit<
  CookTogetherRecipe, 'ingredients' | 'steps'
>;

export async function fetchRecipePage(filters: Filters, offset = 0) {
  let query = supabase
    .from('recipes')
    .select(RECIPE_SUMMARY_COLUMNS, { count: 'exact' })
    .eq('cook_together', true);

  if (filters.difficulty !== 'all') {
    query = query.eq('difficulty', filters.difficulty);
  }

  if (filters.maxMins !== 'all') {
    query = query.lte('prep_mins', filters.maxMins);
  }

  return query
    .order('prep_mins', { ascending: true })
    .order('id', { ascending: true })
    .range(offset, offset + RECIPE_PAGE_SIZE - 1);
}

export async function fetchWeeklyRecipe(recipeId: string) {
  return supabase
    .from('recipes')
    .select(RECIPE_SUMMARY_COLUMNS)
    .eq('cook_together', true)
    .eq('id', recipeId)
    .maybeSingle();
}

export async function fetchRecipeDetails(recipeId: string) {
  return supabase
    .from('recipes')
    .select('*')
    .eq('cook_together', true)
    .eq('id', recipeId)
    .single();
}

function mapRecipeSummary(row: Record<string, unknown>): CookTogetherRecipeSummary {
  return {
    id: String(row.id),
    title: String(row.title ?? 'Untitled recipe'),
    description: typeof row.description === 'string' ? row.description : null,
    difficulty: row.difficulty === 'medium' ? 'medium' : 'easy',
    age_min: Number(row.age_min ?? 0),
    prep_mins: Number(row.prep_mins ?? 0),
    image_url: typeof row.image_url === 'string' ? row.image_url : null,
  };
}

export async function loadRecipeDetails(recipeId: string): Promise<CookTogetherRecipe> {
  const result = await fetchRecipeDetails(recipeId);
  if (result.error || !result.data) {
    throw new Error('We could not load this recipe. Please try again.');
  }
  return {
    ...mapRecipeSummary(result.data),
    ingredients: strings(result.data.ingredients),
    steps: steps(result.data.steps),
  };
}

export function useCookTogetherRecipes(userId?: string, weeklyOnly = false) {
  const { isOffline } = useNetworkStatus();
  const week = useContentWeek();
  const [allRecipes, setAllRecipes] = useState<CookTogetherRecipeSummary[]>([]);
  const [weeklyRecipe, setWeeklyRecipe] = useState<CookTogetherRecipeSummary | null>(null);
  const [pageSize, setPageSize] = useState(RECIPE_PAGE_SIZE);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [paginationError, setPaginationError] = useState<string | null>(null);
  const pageLock = useRef(false);
  const requestVersion = useRef(0);
  const ownerRef = useRef(userId);
  ownerRef.current = userId;
  const [assignmentKnown, setAssignmentKnown] = useState(false);
  const [weeklyRecipeError, setWeeklyRecipeError] = useState<string | null>(null);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [completedIds, setCompletedIds] = useState<Set<string>>(new Set());
  const [bondScore, setBondScore] = useState<number | null>(null);
  const [filters, setFilters] = useState<Filters>({ difficulty: 'all', maxMins: 'all' });
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const version = ++requestVersion.current;
    const valid = () => version === requestVersion.current && ownerRef.current === userId;
    pageLock.current = false;
    setLoadingMore(false);
    setPaginationError(null);
    if (isOffline) {
      setLoading(false);
      setError(null);
      setWeeklyRecipeError(null);
      return;
    }
    setLoading(true);
    setError(null);
    setWeeklyRecipeError(null);
    try {
    const [recipeResult, savedResult, scoreResult, completedResult, assignmentResult] = await Promise.all([
      weeklyOnly ? Promise.resolve({ data: [], error: null, count: 0 }) : fetchRecipePage(filters),
      userId ? supabase.from('user_saved_recipes').select('recipe_id').eq('user_id', userId) : Promise.resolve({ data: [], error: null }),
      userId ? supabase.from('dad_score_view').select('bond_score').eq('user_id', userId).maybeSingle() : Promise.resolve({ data: null, error: null }),
      userId ? supabase.from('bond_logs').select('recipe_id').eq('user_id', userId).eq('activity_type', 'cook_together_recipe').not('recipe_id', 'is', null) : Promise.resolve({ data: [], error: null }),
      supabase.from('free_weekly_recipe_assignments').select('week_start,recipe_id').maybeSingle(),
    ]);
    if (!valid()) return;
    setAssignmentKnown(!assignmentResult.error);
    const assignedId = assignmentResult.data
      ? (assignmentResult.data as WeeklyRecipeAssignmentRow).recipe_id
      : null;
    const assignedResult = assignedId
      ? await fetchWeeklyRecipe(assignedId)
      : { data: null, error: null };

    if (!valid()) return;
    if (!assignmentResult.error && !assignedResult.error) {
      setWeeklyRecipe(assignedResult.data
        ? mapRecipeSummary(assignedResult.data)
        : null);
    }

    if (assignmentResult.error || assignedResult.error || (assignedId && !assignedResult.data)) {
      setWeeklyRecipeError("We couldn't load this week's featured recipe. Please try again.");
    }
    if (recipeResult.error || savedResult.error) {
      setError('Cook Together recipes are unavailable. Please try again.');
    }
    if (!recipeResult.error) {
      const rows = recipeResult.data ?? [];
      setAllRecipes(rows.map(mapRecipeSummary));
      setPageSize(rows.length);
      setHasMore(rows.length < (recipeResult.count ?? rows.length));
    }
    if (!savedResult.error) {
      setSavedIds(new Set((savedResult.data ?? []).map((row: { recipe_id: string }) => row.recipe_id)));
    }
    if (!completedResult.error) {
      setCompletedIds(new Set((completedResult.data ?? []).flatMap((row: { recipe_id: string | null }) => row.recipe_id ? [row.recipe_id] : [])));
    }
    if (!scoreResult.error) {
      setBondScore(typeof scoreResult.data?.bond_score === 'number' ? scoreResult.data.bond_score : null);
    }
    } catch {
      if (!valid()) return;
      setError('Cook Together recipes are unavailable. Please try again.');
      setWeeklyRecipeError("We couldn't load this week's featured recipe. Please try again.");
    } finally {
      if (valid()) setLoading(false);
    }
  }, [isOffline, userId, weeklyOnly, filters]);

  useEffect(() => {
    setWeeklyRecipe(null);
    setAssignmentKnown(false);
  }, [userId, week]);

  useEffect(() => {
    void refresh();
    return () => { requestVersion.current += 1; };
  }, [refresh, week]);

  const loadMore = useCallback(async () => {
    if (weeklyOnly || isOffline || loading || !hasMore || pageLock.current) return;
    const version = requestVersion.current;
    const valid = () => version === requestVersion.current && ownerRef.current === userId;
    pageLock.current = true;
    setLoadingMore(true);
    setPaginationError(null);
    try {
      const result = await fetchRecipePage(filters, pageSize);
      if (!valid()) return;
      if (result.error) throw result.error;
      const rows = result.data ?? [];
      setAllRecipes(current => {
        const existing = new Set(current.map(recipe => recipe.id));
        return [...current, ...rows.map(mapRecipeSummary).filter(recipe => !existing.has(recipe.id))];
      });
      const nextOffset = pageSize + rows.length;
      setPageSize(nextOffset);
      setHasMore(rows.length > 0 && nextOffset < (result.count ?? nextOffset));
    } catch {
      if (valid()) setPaginationError('We could not load more recipes. Please try again.');
    } finally {
      if (valid()) {
        pageLock.current = false;
        setLoadingMore(false);
      }
    }
  }, [weeklyOnly, isOffline, loading, hasMore, filters, pageSize, userId]);

  const recipes = useMemo(() => allRecipes.filter((recipe) =>
    (filters.difficulty === 'all' || recipe.difficulty === filters.difficulty)
    && (filters.maxMins === 'all' || recipe.prep_mins <= filters.maxMins)), [allRecipes, filters]);
  const toggleSaved = useCallback(async (recipeId: string) => {
    if (!userId) return { error: 'Log in to save recipes.' };
    setBusyId(recipeId);
    const saved = savedIds.has(recipeId);
    const result = saved
      ? await supabase.from('user_saved_recipes').delete().eq('user_id', userId).eq('recipe_id', recipeId)
      : await supabase.from('user_saved_recipes').insert({ user_id: userId, recipe_id: recipeId });
    setBusyId(null);
    if (result.error) return { error: 'We could not update this saved recipe.' };
    trackEvent(saved ? 'cook_together_recipe_unsaved' : 'cook_together_recipe_saved', { recipe_id: recipeId }, userId);
    await refresh();
    return { error: null };
  }, [refresh, savedIds, userId]);

  const complete = useCallback(async (recipe: CookTogetherRecipe) => {
    if (!userId) return { error: 'Log in to complete a recipe.' };
    setBusyId(recipe.id);
    const { error: completeError } = await supabase.rpc('complete_cook_together_recipe', { p_recipe_id: recipe.id });
    setBusyId(null);
    if (completeError) return { error: 'We could not mark this recipe complete.' };
    markDashboardStale(userId);
    trackEvent('cook_together_recipe_completed', { recipe_id: recipe.id, difficulty: recipe.difficulty, prep_mins: recipe.prep_mins }, userId);
    await refresh();
    return { error: null };
  }, [refresh, userId]);

  return { recipes, hasMore, loadingMore, paginationError, loadMore, weeklyRecipe, assignmentKnown, weeklyRecipeError, savedIds, completedIds, bondScore, filters, setFilters, loading, busyId, error, refresh, toggleSaved, complete };
}
