import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useIsFocused, useRoute } from '@react-navigation/native';

import { useNetworkStatus } from '../contexts/NetworkContext';
import { supabase } from '../lib/supabase';

export type Therapist = {
  id: string;
  name: string;
  spec: string | null;
  availability: string | null;
  price_per_hour: number | null;
};

export function useTherapists(userId?: string, mode: 'listings' | 'access' = 'listings') {
  const focused = useIsFocused();
  const { key } = useRoute();
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [permission, setPermission] = useState<{ owner: string; allowed: boolean } | null>(null);
  const { isOffline } = useNetworkStatus();
  const [snapshot, setSnapshot] = useState<{ owner: string; rows: Therapist[] } | null>(null);
  const [failedOwner, setFailedOwner] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const active = useRef<AbortController | null>(null);

  const visible = focused && foreground;
  const enabled = visible && !isOffline && Boolean(userId);
  const allowed = enabled && permission && permission.owner === userId ? permission.allowed : undefined;

  const load = useCallback(async (checkOnly = false) => {
    if (!visible) return;
    if (!userId || isOffline || active.current) return;
    const request = new AbortController();
    active.current = request;
    if (!checkOnly) {
      setLoading(true);
      setFailedOwner(null);
    }
    let verified = false;
    const deadline = setTimeout(() => request.abort(), 15000);
    try {
      const access = await supabase.rpc('can_access_therapist_directory').abortSignal(request.signal);
      if (active.current !== request) return;
      if (request.signal.aborted || access.error || typeof access.data !== 'boolean') throw new Error('Directory access unavailable');
      verified = access.data;
      setPermission({ owner: userId, allowed: verified });
      if (!verified) setSnapshot(null);
      if (!verified || mode === 'access' || checkOnly) return;

      const { data, error } = await supabase
        .from('therapists')
        .select('id,name,spec,availability,price_per_hour')
        .order('name', { ascending: true })
        .abortSignal(request.signal);
      if (active.current !== request) return;
      if (request.signal.aborted || error || !Array.isArray(data)) throw error ?? new Error('Invalid directory response');
      setSnapshot({ owner: userId, rows: data });
    } catch {
      if (active.current !== request) return;
      if (!verified) {
        setPermission(null);
        setSnapshot(null);
      }
      setFailedOwner(userId);
    } finally {
      clearTimeout(deadline);
      if (active.current === request) {
        active.current = null;
        setLoading(false);
      }
    }
  }, [visible, isOffline, mode, userId]);
  const refresh = useCallback(() => load(), [load]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setForeground(state === 'active'));
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    let disposed = false;
    const invalidate = () => {
      if (disposed) return;
      active.current?.abort();
      active.current = null;
      setPermission(null);
      setSnapshot(null);
      setFailedOwner(null);
      setLoading(false);
      if (enabled) void refresh();
    };
    invalidate();
    if (!enabled) return;
    const channel = supabase.channel('therapist-access-' + key)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'therapist_directory_settings' }, invalidate)
      .subscribe();
    return () => {
      disposed = true;
      active.current?.abort();
      active.current = null;
      void supabase.removeChannel(channel);
    };
  }, [enabled, key, refresh]);

  // Revalidate expiry and missed Realtime events without polling the listings.
  useEffect(() => {
    if (!enabled || (mode === 'listings' && allowed === undefined)) return;
    const timer = setInterval(() => { void load(allowed === true); }, 60000);
    return () => clearInterval(timer);
  }, [allowed, enabled, load, mode]);

  const rows = allowed && snapshot && snapshot.owner === userId ? snapshot.rows : null;
  const error = !isOffline && failedOwner === userId
    ? rows?.length ? 'Couldn’t refresh the directory.' : 'Couldn’t load the directory.'
    : null;
  const hasData = rows !== null && (rows.length > 0 || (!isOffline && !loading && !error));
  return { allowed, therapists: rows ?? [], hasData, loading, error, refresh };
}
