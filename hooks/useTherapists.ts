import { useCallback, useEffect, useRef, useState } from 'react';

import { useNetworkStatus } from '../contexts/NetworkContext';
import { supabase } from '../lib/supabase';

export type Therapist = {
  id: string;
  name: string;
  spec: string | null;
  availability: string | null;
  price_per_hour: number | null;
};

export function useTherapists(userId?: string) {
  const { isOffline } = useNetworkStatus();
  const [snapshot, setSnapshot] = useState<{ owner: string; rows: Therapist[] } | null>(null);
  const [failedOwner, setFailedOwner] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const active = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    if (!userId || isOffline || active.current) return;
    const request = new AbortController();
    active.current = request;
    setLoading(true);
    setFailedOwner(null);
    const deadline = setTimeout(() => request.abort(), 15000);
    try {
      const { data, error } = await supabase
        .from('therapists')
        .select('id,name,spec,availability,price_per_hour')
        .order('name', { ascending: true })
        .abortSignal(request.signal);
      if (active.current !== request) return;
      if (error || !Array.isArray(data)) throw error ?? new Error('Invalid directory response');
      setSnapshot({ owner: userId, rows: data });
    } catch {
      if (active.current === request) setFailedOwner(userId);
    } finally {
      clearTimeout(deadline);
      if (active.current === request) {
        active.current = null;
        setLoading(false);
      }
    }
  }, [isOffline, userId]);

  useEffect(() => {
    setSnapshot(previous => previous?.owner === userId ? previous : null);
    setFailedOwner(null);
    if (isOffline || !userId) setLoading(false);
    else void refresh();
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [refresh, userId, isOffline]);

  const rows = snapshot && snapshot.owner === userId ? snapshot.rows : null;
  const error = !isOffline && failedOwner === userId
    ? rows?.length ? 'Couldn’t refresh the directory.' : 'Couldn’t load the directory.'
    : null;
  const hasData = rows !== null && (rows.length > 0 || (!isOffline && !loading && !error));
  return { therapists: rows ?? [], hasData, loading, error, refresh };
}
