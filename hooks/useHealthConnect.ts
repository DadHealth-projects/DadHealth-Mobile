import { useCallback, useEffect, useRef, useState } from 'react';

import {
  HealthConnectError,
  connectHealthConnect,
  disconnectHealthConnect,
  getHealthConnectAuthorization,
  getHealthConnectCapability,
  getHealthConnectIntegration,
  openHealthConnectSettings,
  syncHealthConnect,
  type HealthConnectAuthorization,
  type HealthConnectCapability,
  type HealthConnectIntegration,
} from '../lib/healthConnect';

export function useHealthConnect(userId?: string) {
  const [capability, setCapability] = useState<HealthConnectCapability>('unsupported');
  const [authorization, setAuthorization] = useState<HealthConnectAuthorization>('unknown');
  const [integration, setIntegration] = useState<HealthConnectIntegration | null>(null);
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
    setLoading(Boolean(userId));
    try {
      const nextCapability = await getHealthConnectCapability();
      if (!mounted.current || owner.current !== userId || request !== refreshRequest.current) return;
      setCapability(nextCapability);
      if (!userId) {
        setIntegration(null);
        setConnectionUnavailable(false);
        setAuthorization('unknown');
        setError(null);
        return;
      }

      const [nextIntegration, nextAuthorization] = await Promise.all([
        getHealthConnectIntegration(userId),
        nextCapability === 'available'
          ? getHealthConnectAuthorization()
          : Promise.resolve<HealthConnectAuthorization>('unknown'),
      ]);
      if (!mounted.current || owner.current !== userId || request !== refreshRequest.current) return;
      setIntegration(nextIntegration);
      setConnectionUnavailable(false);
      setAuthorization(nextAuthorization);
      setError(null);
    } catch {
      if (!mounted.current || owner.current !== userId || request !== refreshRequest.current) return;
      setConnectionUnavailable(true);
      setError('We couldn’t load your Health Connect connection. Please try again.');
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
      const result = await connectHealthConnect(userId);
      if (!mounted.current || owner.current !== userId) return null;
      await refresh();
      if (!mounted.current || owner.current !== userId) return null;
      return result;
    } catch (caughtError) {
      if (!mounted.current || owner.current !== userId) return null;
      if (caughtError instanceof Error && caughtError.message === 'health_read_incomplete') {
        await refresh();
        if (!mounted.current || owner.current !== userId) return null;
        setError('Some Health Connect data could not be synced. Available data may have been saved. Check your health permissions and try again.');
        return null;
      }
      setError(getHealthConnectConnectionError(caughtError));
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
      const result = await syncHealthConnect(userId, 7);
      if (!mounted.current || owner.current !== userId) return null;
      await refresh();
      if (!mounted.current || owner.current !== userId) return null;
      return result;
    } catch (caughtError) {
      if (!mounted.current || owner.current !== userId) return null;
      if (caughtError instanceof Error && caughtError.message === 'health_read_incomplete') {
        await refresh();
        if (!mounted.current || owner.current !== userId) return null;
        setError('Some Health Connect data could not be synced. Available data may have been saved. Check your health permissions and try again.');
        return null;
      }

      setError(
        caughtError instanceof HealthConnectError && caughtError.code === 'not_connected'
          ? 'Health Connect is no longer linked to this account. Connect again to resume syncing.'
          : caughtError instanceof HealthConnectError && caughtError.code === 'permission_denied'
            ? 'Health Connect access isn’t enabled. You can change this anytime in Health Connect settings.'
            : 'We couldn’t sync with Health Connect. Please try again.',
      );
      // A server "not linked" answer means the link is gone: re-read it so the screen offers Connect.
      if (caughtError instanceof HealthConnectError && caughtError.code === 'not_connected') void refresh();

      if (caughtError instanceof HealthConnectError && caughtError.code === 'permission_denied') {
        await refresh();
        if (!mounted.current || owner.current !== userId) return null;
        setError('Health Connect access is not enabled. Check your health permissions and try again.');
      }
      return null;
    } finally {
      operation.current = false;
      if (mounted.current && owner.current === userId) setSaving(false);
    }
  }, [refresh, userId]);

  /** App-level disconnect: stops imports and removes the link. It does not change Health Connect permissions. */
  const disconnect = useCallback(async () => {
    if (!userId || !mounted.current || owner.current !== userId || operation.current) return false;
    operation.current = true;
    refreshRequest.current += 1;
    setLoading(false);
    setSaving(true);
    setError(null);
    try {
      await disconnectHealthConnect(userId);
      if (!mounted.current || owner.current !== userId) return false;
      refreshRequest.current += 1;
      setIntegration(null);
      setConnectionUnavailable(false);
      setAuthorization('unknown');
      setLoading(false);
      return true;
    } catch {
      if (mounted.current && owner.current === userId) setError('We couldn’t disconnect Health Connect. Please try again.');
      return false;
    } finally {
      operation.current = false;
      if (mounted.current && owner.current === userId) setSaving(false);
    }
  }, [userId]);

  return {
    capability,
    authorization,
    integration,
    connectionUnavailable,
    loading,
    saving,
    error,
    refresh,
    connect,
    sync,
    disconnect,
    openSettings: openHealthConnectSettings,
  };
}

function getHealthConnectConnectionError(error: unknown) {
  if (error instanceof HealthConnectError) {
    if (error.code === 'provider_update_required') {
      return 'Health Connect needs to be updated before Dad Health can connect.';
    }
    if (error.code === 'unavailable') return 'Health Connect isn’t available on this device.';
    if (error.code === 'permission_denied') {
      return 'Health Connect access wasn’t enabled. You can change this anytime in Health Connect settings.';
    }
  }

  return 'We couldn’t connect to Health Connect. Please try again.';
}
