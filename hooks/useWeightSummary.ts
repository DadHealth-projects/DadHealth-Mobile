import { useCallback, useEffect, useRef, useState } from 'react';
import { useNetworkStatus } from '../contexts/NetworkContext';
import { subscribeHealthDataChanges } from '../lib/healthDataChanges';
import { readRecentWeights, type WeightLog } from '../lib/weightLogs';
import { readWeightUnit } from '../lib/weightPreferences';
import {
  formatWeight,
  formatWeightChange,
  type WeightUnit,
} from '../lib/weightUnits';

type WeightSnapshot = {
  owner: string;
  rows: WeightLog[];
  unit: WeightUnit;
};

export function useWeightSummary(userId?: string, since?: string, refreshing = false) {
  const { isOffline } = useNetworkStatus();
  const pulling = useRef(refreshing);
  const generation = useRef(0);
  const [snapshot, setSnapshot] = useState<WeightSnapshot | null>(null);
  const [failedOwner, setFailedOwner] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const request = ++generation.current;

    if (!userId || isOffline) return;

    try {
      const [rows, unit] = await Promise.all([
        readRecentWeights(userId, since),
        readWeightUnit(userId),
      ]);

      if (request !== generation.current) return;

      setSnapshot({ owner: userId, rows, unit });
      setFailedOwner(null);
    } catch {
      if (request !== generation.current) return;

      setFailedOwner(userId);
    }
  }, [userId, isOffline, since]);

  useEffect(() => {
    if (!userId) {
      setSnapshot(null);
      setFailedOwner(null);
    }

    void refresh();

    return () => {
      generation.current += 1;
    };
  }, [userId, refresh]);

  // Native sync can emit several changes during one Body refresh.
  useEffect(() => {
    const finished = pulling.current && !refreshing;
    pulling.current = refreshing;
    if (finished) void refresh();
  }, [refreshing, refresh]);

  useEffect(() => subscribeHealthDataChanges(owner => {
    if (owner === userId && !pulling.current) void refresh();
  }), [userId, refresh]);

  const current = snapshot?.owner === userId ? snapshot : null;
  const latest = current?.rows[0];
  const previous = current?.rows[1];

  return {
    rows: current?.rows ?? null,
    unit: current?.unit ?? null,
    stale: isOffline || failedOwner === userId,
    weightDisplay: current && latest
      ? formatWeight(latest.weight_kg, current.unit)
      : null,
    weightChange: current && latest && previous
      ? formatWeightChange(
          latest.weight_kg,
          previous.weight_kg,
          current.unit,
        )
      : null,
    latest: latest ?? null,
    known: current !== null,
    unavailable: current === null
      && (isOffline || failedOwner === userId),
    refresh,
  };
}
