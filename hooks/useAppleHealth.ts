import { useCallback, useEffect, useRef, useState } from 'react';

import {
  AppleHealthError,
  connectAppleHealth,
  disconnectAppleHealth,
  getAppleHealthAuthorization,
  getAppleHealthCapability,
  getAppleHealthIntegration,
  syncAppleHealth,
  type AppleHealthCapability,
  type AppleHealthAuthorization,
  type AppleHealthIntegration,
} from '../lib/appleHealth';

export function useAppleHealth(userId?: string) {
  const [capability, setCapability] = useState<AppleHealthCapability>(() => getAppleHealthCapability());
  const [authorization, setAuthorization] = useState<AppleHealthAuthorization>('unknown');
  const [integration, setIntegration] = useState<AppleHealthIntegration | null>(null);
  const [loading, setLoading] = useState(Boolean(userId));
  const [saving, setSaving] = useState(false);
  const [connectionUnavailable, setConnectionUnavailable] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Results that arrive after an account switch must never reach this account's screen.
  const owner = useRef(userId);
  owner.current = userId;
  const mounted = useRef(true);
  const operation = useRef(false);
  const refreshRequest = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      refreshRequest.current += 1;
    };
  }, []);

  const refresh = useCallback(async () => {
    if (!mounted.current || owner.current !== userId) return;
    const request = ++refreshRequest.current;
    setCapability(getAppleHealthCapability());
    if (!userId) {
      setIntegration(null);
      setConnectionUnavailable(false);
      setAuthorization('unknown');
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const currentCapability = getAppleHealthCapability();
      const [nextIntegration, nextAuthorization] = await Promise.all([
        getAppleHealthIntegration(userId),
        currentCapability === 'available'
          ? getAppleHealthAuthorization()
          : Promise.resolve<AppleHealthAuthorization>('unknown'),
      ]);
      if (!mounted.current || owner.current !== userId || request !== refreshRequest.current) return;
      setIntegration(nextIntegration);
      setConnectionUnavailable(false);
      setAuthorization(nextAuthorization);
      setError(null);
    } catch {
      if (!mounted.current || owner.current !== userId || request !== refreshRequest.current) return;
      setConnectionUnavailable(true);
      setError('We couldn’t load your Apple Health connection. Please try again.');
    } finally {
      if (mounted.current && owner.current === userId && request === refreshRequest.current) setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    setIntegration(null);
    setConnectionUnavailable(false);
    setAuthorization('unknown');
    setError(null);
    setSaving(false);
    void refresh();
  }, [refresh]);

  const connect = useCallback(async () => {
    if (!userId || !mounted.current || owner.current !== userId || operation.current) return null;
    operation.current = true;
    refreshRequest.current += 1;
    setLoading(false);
    setSaving(true);
    setError(null);
    try {
      const result = await connectAppleHealth(userId);
      if (!mounted.current || owner.current !== userId) return null;
      await refresh();
      if (!mounted.current || owner.current !== userId) return null;
      return result;
    } catch (caughtError) {
      if (!mounted.current || owner.current !== userId) return null;
      if (caughtError instanceof Error && caughtError.message === 'health_read_incomplete') {
        await refresh();
        if (!mounted.current || owner.current !== userId) return null;
        setError('Some Apple Health data could not be synced. Available data may have been saved. Check your health permissions and try again.');
        return null;
      }
      setError(getAppleHealthConnectionError(caughtError));
      return null;
    } finally {
      operation.current = false;
      if (mounted.current && owner.current === userId) setSaving(false);
    }
  }, [refresh, userId]);

  const sync = useCallback(async () => {
    if (!userId || !mounted.current || owner.current !== userId || operation.current) return null;
    operation.current = true;
    refreshRequest.current += 1;
    setLoading(false);
    setSaving(true);
    setError(null);
    try {
      const result = await syncAppleHealth(userId, 7);
      if (!mounted.current || owner.current !== userId) return null;
      await refresh();
      if (!mounted.current || owner.current !== userId) return null;
      return result;
    } catch (caughtError) {
      if (!mounted.current || owner.current !== userId) return null;
      if (caughtError instanceof Error && caughtError.message === 'health_read_incomplete') {
        await refresh();
        if (!mounted.current || owner.current !== userId) return null;
        setError('Some Apple Health data could not be synced. Available data may have been saved. Check your health permissions and try again.');
        return null;
      }

      setError(
        caughtError instanceof AppleHealthError && caughtError.code === 'not_connected'
          ? 'Apple Health is no longer linked to this account. Connect again to resume syncing.'
          : caughtError instanceof AppleHealthError && caughtError.code === 'permission_denied'
            ? 'Apple Health access wasn’t enabled. You can change this anytime in iPhone Settings.'
            : 'We couldn’t sync with Apple Health. Please try again.',
      );
      // A server "not linked" answer means the link is gone: re-read it so the screen offers Connect.
      if (caughtError instanceof AppleHealthError && caughtError.code === 'not_connected') void refresh();

      if (caughtError instanceof AppleHealthError && caughtError.code === 'permission_denied') {
        await refresh();
        if (!mounted.current || owner.current !== userId) return null;
        setError('Apple Health access is not enabled. Check your health permissions and try again.');
      }
      return null;
    } finally {
      operation.current = false;
      if (mounted.current && owner.current === userId) setSaving(false);
    }
  }, [refresh, userId]);

  /** App-level disconnect: stops imports and removes the link. It does not change system permissions. */
  const disconnect = useCallback(async () => {
    if (!userId || !mounted.current || owner.current !== userId || operation.current) return false;
    operation.current = true;
    refreshRequest.current += 1;
    setLoading(false);
    setSaving(true);
    setError(null);
    try {
      await disconnectAppleHealth(userId);
      if (!mounted.current || owner.current !== userId) return false;
      refreshRequest.current += 1;
      setIntegration(null);
      setConnectionUnavailable(false);
      setAuthorization('unknown');
      setLoading(false);
      return true;
    } catch {
      if (mounted.current && owner.current === userId) setError('We couldn’t disconnect Apple Health. Please try again.');
      return false;
    } finally {
      operation.current = false;
      if (mounted.current && owner.current === userId) setSaving(false);
    }
  }, [userId]);

  return { capability, authorization, integration, connectionUnavailable, loading, saving, error, refresh, connect, sync, disconnect };
}

function getAppleHealthConnectionError(error: unknown) {
  if (error instanceof AppleHealthError) {
    if (error.code === 'unavailable') return 'Apple Health isn’t available on this device.';
    if (error.code === 'permission_denied') {
      return 'Apple Health access wasn’t enabled. You can change this anytime in iPhone Settings.';
    }
  }

  return 'We couldn’t connect to Apple Health. Please try again.';
}
