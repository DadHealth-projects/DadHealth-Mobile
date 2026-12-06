import { useEffect, useState } from 'react';

import { useNetworkStatus } from '../contexts/NetworkContext';
import { fetchProInsight } from '../lib/proInsights';

export type DadScoreHistoryPoint = {
  week_start: string;
  total_score: number;
  score_model_version?: string | null;
  mind_score: number;
  body_score: number;
  bond_score: number;
  mind_has_data: boolean;
  body_has_data: boolean;
  bond_has_data: boolean;
};

type DadScoreHistoryResponse = {
  points: DadScoreHistoryPoint[];
  historicalPoints?: DadScoreHistoryPoint[];
  latestModelVersion?: string | null;
};

export function useDadScoreHistory(userId?: string) {
  const { isOffline } = useNetworkStatus();
  const [state, setState] = useState<{
    owner: string | null;
    points: DadScoreHistoryPoint[];
    historicalPoints: DadScoreHistoryPoint[];
    latestModelVersion: string | null;
    loading: boolean;
    error: boolean;
  }>({
    owner: null,
    points: [],
    historicalPoints: [],
    latestModelVersion: null,
    loading: false,
    error: false,
  });

  useEffect(() => {
    let active = true;

    const initial = {
      owner: userId ?? null,
      points: [],
      historicalPoints: [],
      latestModelVersion: null,
      loading: Boolean(userId && !isOffline),
      error: false,
    };

    setState(initial);

    if (!userId || isOffline) {
      return () => { active = false; };
    }

    void fetchProInsight<DadScoreHistoryResponse>('score-history', undefined, userId)
      .then((result) => {
        if (!active) return;
        setState({
          owner: userId,
          points: result.points,
          historicalPoints: result.historicalPoints ?? [],
          latestModelVersion: result.latestModelVersion ?? null,
          loading: false,
          error: false,
        });
      })
      .catch(() => {
        if (!active) return;
        setState({
          ...initial,
          loading: false,
          error: true,
        });
      });

    return () => { active = false; };
  }, [isOffline, userId]);

  const current = Boolean(userId && !isOffline && state.owner === userId);

  return {
    points: current ? state.points : [],
    historicalPoints: current ? state.historicalPoints : [],
    latestModelVersion: current ? state.latestModelVersion : null,
    loading: current ? state.loading : Boolean(userId && !isOffline),
    error: current ? state.error : false,
  };
}
