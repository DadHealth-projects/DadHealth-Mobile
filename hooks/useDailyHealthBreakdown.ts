import { Platform } from 'react-native';
import { syncAppleHealthIfConnected } from '../lib/appleHealth';
import { HealthConnectError, syncHealthConnectIfConnected } from '../lib/healthConnect';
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

let cachedSnapshot: BreakdownState | null = null;
let cacheDirty = false;

subscribeHealthDataChanges(changedOwner => {
  if (cachedSnapshot?.owner === changedOwner) cacheDirty = true;
});

subscribeManualActivityChanges(() => {
  cacheDirty = true;
});

function getCachedSnapshot(userId?: string) {
  if (
    cachedSnapshot?.owner !== userId ||
    cachedSnapshot?.generation !== getHealthSyncGeneration()
  ) {
    cachedSnapshot = null;
    cacheDirty = false;
  }
  return cachedSnapshot;
}

export function useDailyHealthBreakdown(userId?: string) {
  const { isOffline } = useNetworkStatus();

  const [snapshot, setSnapshot] =
    useState<BreakdownState | null>(() => getCachedSnapshot(userId));

  const [loading, setLoading] = useState(Boolean(userId && !getCachedSnapshot(userId)));
  const [error, setError] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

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

  const refresh = useCallback(async (silent = false) => {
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

    if (!silent) setLoading(true);
    setError(null);

    try {
      const rows = await getDailyHealthBreakdown(userId);

      if (!isCurrent()) return;

      const nextSnapshot = {
        owner: userId,
        generation,
        rows,
      };
      cachedSnapshot = nextSnapshot;
      cacheDirty = false;
      setSnapshot(nextSnapshot);
    } catch (cause) {
      if (!isCurrent()) return;

      if (__DEV__) {
        console.warn('[HealthRefresh] Backend read failed', {
          errorType: cause instanceof Error ? cause.name : typeof cause,
        });
      }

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

  const [refreshing, setRefreshing] = useState(false);
  const syncLock = useRef(false);

  const syncAndRefresh = useCallback(async () => {
    if (!userId || isOffline || syncLock.current) return;

    setSyncError(null);
    syncLock.current = true;
    setRefreshing(true);
    const generation = getHealthSyncGeneration();

    const isCurrent = () =>
      mounted.current &&
      owner.current === userId &&
      generation === getHealthSyncGeneration();

    let syncFailed = false;

    try {
      if (Platform.OS === 'ios') {
        await syncAppleHealthIfConnected(userId, {
          force: true, days: 7,
        });
      } else if (Platform.OS === 'android') {
        await syncHealthConnectIfConnected(userId, {
          force: true, days: 7,
        });
      }
    } catch (cause) {
      if (__DEV__) {
        console.warn('[HealthRefresh] Native sync failed', {
          platform: Platform.OS,
          errorType: cause instanceof Error ? cause.name : typeof cause,
          errorCode: cause instanceof HealthConnectError ? cause.code : undefined,
        });
      }
      syncFailed = true;
    } finally {
      try {
        if (isCurrent()) {
          await refresh(true);
          if (syncFailed && isCurrent()) {
            setSyncError('Health data could not be synced. Pull down to refresh.');
          }
        }
      } finally {
        syncLock.current = false;
        if (mounted.current && owner.current === userId) {
          setRefreshing(false);
        }
      }
    }
  }, [userId, isOffline, refresh]);

  useEffect(() => {
    const cached = getCachedSnapshot(userId);
    setSnapshot(cached);
    setLoading(Boolean(userId && !cached && !isOffline));
    setError(null);
    setSyncError(null);
  }, [userId]);

  useFocusEffect(useCallback(() => {
    const cached = getCachedSnapshot(userId);

    if (cached) {
      setSnapshot(cached);
      setLoading(false);
      if (cacheDirty && !syncLock.current) void refresh(true);
    } else if (!syncLock.current) {
      void refresh();
    }

    const manual = subscribeManualActivityChanges(() => {
      if (!syncLock.current) void refresh(true);
    });

    const health = subscribeHealthDataChanges(changedOwner => {
      if (changedOwner === userId && !syncLock.current) {
        void refresh(true);
      }
    });

    return () => {
      request.current += 1;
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
    syncError,
    isOffline,
    refresh,
    refreshing,
    syncAndRefresh,
  };
}
