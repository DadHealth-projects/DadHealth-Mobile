import { useCallback, useEffect } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { useNetworkStatus } from '../contexts/NetworkContext';
import { useAuth } from '../contexts/AuthContext';
import { syncAppleHealthIfConnected } from '../lib/appleHealth';

export default function AppleHealthManager() {
  const { user, onboardingComplete } = useAuth();
  const { isKnown, isOffline } = useNetworkStatus();
  const userId = user?.id;

  const sync = useCallback(() => {
    if (!userId || !onboardingComplete || !isKnown || isOffline) return;
    void syncAppleHealthIfConnected(userId).catch(() => undefined);
  }, [onboardingComplete, userId, isKnown, isOffline]);

  useEffect(() => {
    const task = requestIdleCallback(sync);
    const subscription = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') sync();
    });
    return () => { cancelIdleCallback(task); subscription.remove(); };
  }, [sync]);

  return null;
}
