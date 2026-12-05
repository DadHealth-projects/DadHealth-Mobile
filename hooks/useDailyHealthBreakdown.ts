import { AppState } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { subscribeHealthDataChanges } from '../lib/healthDataChanges';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import { useNetworkStatus } from '../contexts/NetworkContext';
import {
  getDailyHealthBreakdown,
  type DailyHealthBreakdown,
} from '../lib/dailyHealthBreakdown';
import { getHealthSyncGeneration } from '../lib/healthSyncCore';
import { subscribeManualActivityChanges } from '../lib/manualActivities';

type BreakdownState = {
  owner: string;
  generation: number;
  rows: DailyHealthBreakdown[];
};

export function useDailyHealthBreakdown(userId?: string) {
  const { isOffline } = useNetworkStatus();

  const [snapshot, setSnapshot] =
    useState<BreakdownState | null>(null);

  const [loading, setLoading] = useState(Boolean(userId));
  const [error, setError] = useState<string | null>(null);

  const owner = useRef(userId);
  owner.current = userId;

  const request = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
      request.current += 1;
    };
  }, []);

  const refresh = useCallback(async () => {
    if (!mounted.current || owner.current !== userId) return;

    const id = ++request.current;
    const generation = getHealthSyncGeneration();

    const isCurrent = () =>
      mounted.current &&
      owner.current === userId &&
      request.current === id &&
      generation === getHealthSyncGeneration();

    if (!userId) {
      setSnapshot(null);
      setLoading(false);
      setError(null);
      return;
    }

    if (isOffline) {
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const rows = await getDailyHealthBreakdown(userId);

      if (!isCurrent()) return;

      setSnapshot({
        owner: userId,
        generation,
        rows,
      });
    } catch {
      if (!isCurrent()) return;

      setError(
        'Could not update your daily health data. Please try again.'
      );
    } finally {
      if (
        mounted.current &&
        owner.current === userId &&
        request.current === id
      ) {
        setLoading(false);
      }
    }
  }, [isOffline, userId]);

  useEffect(() => {
    setSnapshot(null);
    setError(null);
  }, [userId]);

  useFocusEffect(useCallback(() => {
    void refresh();
    const app = AppState.addEventListener('change', state => {
      if (state === 'active') void refresh();
    });
    const manual = subscribeManualActivityChanges(() => { void refresh(); });
    const health = subscribeHealthDataChanges(changedOwner => {
      if (changedOwner === userId) void refresh();
    });
    return () => {
      request.current += 1;
      app.remove();
      manual();
      health();
    };
  }, [refresh, userId]));

  const rows =
    snapshot?.owner === userId &&
    snapshot?.generation === getHealthSyncGeneration()
      ? snapshot.rows
      : [];

  return {
    rows,
    loading,
    error,
    isOffline,
    refresh,
  };
}
