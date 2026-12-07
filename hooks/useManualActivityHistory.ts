import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import {
  fetchManualActivityHistory,
  subscribeManualActivityChanges,
  type ManualActivityPillar,
  type ManualActivityRow,
} from '../lib/manualActivities';

type HistoryState = {
  key: string;
  activities: ManualActivityRow[];
  loading: boolean;
  error: string | null;
  loaded: boolean;
};

export function useManualActivityHistory(
  userId: string | undefined,
  pillar: ManualActivityPillar
) {
  const key = `${userId ?? 'guest'}:${pillar}`;
  const requestRef = useRef(0);
  const activeKey = useRef<string | null>(null);

  const [state, setState] = useState<HistoryState>({
    key,
    activities: [],
    loading: Boolean(userId),
    error: null,
    loaded: false,
  });

  useLayoutEffect(() => {
    activeKey.current = key;
    return () => {
      activeKey.current = null;
      requestRef.current += 1;
    };
  }, [key]);

  const refresh = useCallback(async () => {
    if (activeKey.current !== key) return;

    const request = ++requestRef.current;

    if (!userId) {
      setState({
        key,
        activities: [],
        loading: false,
        error: null,
        loaded: false,
      });
      return;
    }

    setState(previous => ({
      key,
      activities: previous.key === key ? previous.activities : [],
      loaded: previous.key === key && previous.loaded,
      loading: true,
      error: null,
    }));

    try {
      const activities = await fetchManualActivityHistory(userId, pillar);

      if (request !== requestRef.current || activeKey.current !== key) return;

      setState({
        key,
        activities,
        loading: false,
        error: null,
        loaded: true,
      });
    } catch {
      if (request !== requestRef.current || activeKey.current !== key) return;

      setState(previous => {
        if (previous.key !== key) return previous;

        return {
          ...previous,
          loading: false,
          error: previous.loaded
            ? null
            : 'Activity history is currently unavailable.',
        };
      });
    }
  }, [key, pillar, userId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(
    () => subscribeManualActivityChanges(() => { void refresh(); }),
    [refresh]
  );

  const current = state.key === key ? state : null;

  return {
    activities: current?.activities ?? [],
    loading: current?.loading ?? Boolean(userId),
    error: current?.error ?? null,
    loaded: current?.loaded ?? false,
    refresh,
  };
}
