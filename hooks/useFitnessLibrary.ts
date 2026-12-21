import { useContentWeek } from './useContentWeek';
import { londonWeekStart } from '../lib/calendarWeek';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';

import { useNetworkStatus } from '../contexts/NetworkContext';
import { supabase } from '../lib/supabase';
import { createFitnessLibraryRefreshGate, shouldRefreshFitnessLibraryOnResume } from '../lib/fitnessLibraryRefresh';
import { selectWeeklyWorkout } from '../lib/weeklyWorkoutSelection';

export type FitnessWorkoutExercise = {
  name?: string;
  sets?: number | string;
  reps_or_duration?: string;
  rest_period?: string;
  muscle_group?: string;
  beginner_modification?: string;
};

export type FitnessWorkout = {
  id: string;
  title: string;
  duration_mins: number;
  equipment: 'none' | 'dumbbells' | 'full_gym';
  focus: 'full_body' | 'upper' | 'lower' | 'core';
  exercises: FitnessWorkoutExercise[];
  source: 'admin' | 'ai_generated';
  access_level?: 'free' | 'pro';
};

type WeeklyWorkoutAssignmentRow = {
  workout_id: string;
  week_start: string;
};

type FitnessLibrarySnapshot = {
  workouts: FitnessWorkout[];
  weeklyWorkout: FitnessWorkout | null;
  assignmentKnown: boolean;
  error: string | null;
  assignmentError: string | null;
};

const fitnessLibraryRequests = new Map<string, Promise<FitnessLibrarySnapshot>>();

async function fetchFitnessLibrary(userId?: string): Promise<FitnessLibrarySnapshot> {
  const adminQuery = supabase
    .from('workouts')
    .select('id,title,duration_mins,equipment,focus,exercises,source,access_level')
    .eq('source', 'admin')
    .order('created_at', { ascending: false });
  const assignmentQuery = supabase
    .from('free_weekly_workout_assignments')
    .select('week_start,workout_id')
    .order('week_start', { ascending: false })
    .limit(1)
    .maybeSingle();

  const [adminResult, generatedResult, assignmentResult] = await Promise.all([
    adminQuery,
    userId
      ? supabase
        .from('workouts')
        .select('id,title,duration_mins,equipment,focus,exercises,source,access_level')
        .eq('user_id', userId)
        .eq('source', 'ai_generated')
        .order('created_at', { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    Promise.resolve(assignmentQuery).catch(() => ({ data: null, error: true })),
  ]);

  if (adminResult.error || generatedResult.error) {
    return {
      workouts: [],
      weeklyWorkout: null,
      assignmentKnown: false,
      assignmentError: null,
      error: userId
        ? 'We could not load your workouts. Please try again.'
        : 'We could not load the workout library. Please try again.',
    };
  }

  const adminWorkouts = (adminResult.data ?? []) as FitnessWorkout[];
  const generatedWorkouts = (generatedResult.data ?? []) as FitnessWorkout[];
  const assignment = assignmentResult.data as WeeklyWorkoutAssignmentRow | null;
  const weeklyWorkout = selectWeeklyWorkout(adminWorkouts, assignment);
  // An assignment whose workout cannot be read is not a confirmed empty week.
  const assignmentUnavailable = Boolean(assignmentResult.error || (assignment && !weeklyWorkout));
  return {
    workouts: [...generatedWorkouts, ...adminWorkouts],
    weeklyWorkout,
    assignmentKnown: !assignmentUnavailable,
    error: null,
    assignmentError: assignmentUnavailable ? 'We could not confirm this week’s Free workout. Please try again.' : null,
  };
}

async function loadFitnessLibrary(userId: string | undefined, forceFresh: boolean): Promise<FitnessLibrarySnapshot> {
  const key = (userId ?? 'public') + ':' + londonWeekStart();
  const activeRequest = fitnessLibraryRequests.get(key);
  if (activeRequest) {
    const activeResult = await activeRequest;
    if (!forceFresh) return activeResult;
    // Concurrent focus/resume refreshes join one follow-up request.
    const followUpRequest = fitnessLibraryRequests.get(key);
    if (followUpRequest) return followUpRequest;
  }

  let request: Promise<FitnessLibrarySnapshot>;
  request = fetchFitnessLibrary(userId).finally(() => {
    if (fitnessLibraryRequests.get(key) === request) fitnessLibraryRequests.delete(key);
  });
  fitnessLibraryRequests.set(key, request);
  return request;
}

export function useFitnessLibrary(
  userId?: string,
  enabled = true,
  appStateRefreshEnabled = enabled,
  focusRefreshEnabled = enabled,
) {
  const { isOffline } = useNetworkStatus();
  const week = useContentWeek();
  const retainedWeek = useRef(week);
  const [workouts, setWorkouts] = useState<FitnessWorkout[]>([]);
  const [weeklyWorkout, setWeeklyWorkout] = useState<FitnessWorkout | null>(null);
  const [assignmentKnown, setAssignmentKnown] = useState(false);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const [assignmentError, setAssignmentError] = useState<string | null>(null);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [contentOwner, setContentOwner] = useState(userId);
  const retainedOwner = useRef(userId);
  const currentOwner = useRef(userId);
  currentOwner.current = userId;
  const latestRequest = useRef(0);
  const hasFocused = useRef(false);
  const [automaticRefreshGate] = useState(() => createFitnessLibraryRefreshGate());

  const load = useCallback(async (forceFresh: boolean) => {
    const requestId = ++latestRequest.current;
    if (retainedWeek.current !== week) {
      retainedWeek.current = week;
      setWeeklyWorkout(null);
      setAssignmentKnown(false);
      setAssignmentError(null);
      hasFocused.current = false;
    }
    if (retainedOwner.current !== userId) {
      retainedOwner.current = userId;
      setContentOwner(userId);
      setWorkouts([]);
      setWeeklyWorkout(null);
      setAssignmentKnown(false);
      setAssignmentError(null);
      setHasLoaded(false);
      setError(null);
    }
    if (!enabled) {
      setLoading(false);
      return;
    }
    if (isOffline) {
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);
    // Keep the current assignment and workout visible during refresh.
    try {
      const result = await loadFitnessLibrary(userId, forceFresh);
      if (requestId !== latestRequest.current || currentOwner.current !== userId) return;
      if (result.error) {
        setError(result.error);
      } else {
        setWorkouts(result.workouts);
        setHasLoaded(true);
        setAssignmentError(result.assignmentError);
        if (result.assignmentKnown) {
          setWeeklyWorkout(result.weeklyWorkout);
          setAssignmentKnown(true);
        }
        setError(null);
      }
    } catch {
      if (requestId !== latestRequest.current || currentOwner.current !== userId) return;
      setError(userId
        ? 'We could not load your workouts. Please try again.'
        : 'We could not load the workout library. Please try again.');
    } finally {
      if (requestId === latestRequest.current && currentOwner.current === userId) setLoading(false);
    }
  }, [enabled, isOffline, userId, week]);

  const refresh = useCallback(() => load(true), [load]);
  const refreshAutomatically = useCallback((source: 'focus' | 'resume') => {
    if (retainedWeek.current !== londonWeekStart()) return;
    void automaticRefreshGate(source, () => load(true));
  }, [automaticRefreshGate, load]);

  useEffect(() => {
    void load(false);
  }, [load]);

  useFocusEffect(useCallback(() => {
    if (!hasFocused.current) {
      hasFocused.current = true;
      return;
    }
    if (userId && !isOffline && enabled && focusRefreshEnabled) refreshAutomatically('focus');
  }, [enabled, focusRefreshEnabled, isOffline, refreshAutomatically, userId]));

  useEffect(() => {
    let previousState = AppState.currentState;
    const subscription = AppState.addEventListener('change', (nextState) => {
      const resumed = nextState === 'active' && previousState !== 'active' && Boolean(userId);
      if (resumed) {
        if (isOffline) latestRequest.current += 1;
        else if (shouldRefreshFitnessLibraryOnResume({
          nextState,
          previousState,
          userId,
          enabled: appStateRefreshEnabled,
        })) refreshAutomatically('resume');
      }
      previousState = nextState;
    });
    return () => {
      latestRequest.current += 1;
      subscription.remove();
    };
  }, [appStateRefreshEnabled, isOffline, refreshAutomatically, userId]);

  const sameOwner = contentOwner === userId;
  return {
    workouts: sameOwner ? workouts : [],
    weeklyWorkout: sameOwner ? weeklyWorkout : null,
    assignmentKnown: sameOwner && assignmentKnown,
    hasLoaded: sameOwner && hasLoaded,
    loading: sameOwner ? loading : enabled,
    error: sameOwner ? error ?? assignmentError : null,
    libraryError: sameOwner ? error : null,
    assignmentError: sameOwner ? assignmentError : null,
    isOffline,
    refresh,
  };
}
