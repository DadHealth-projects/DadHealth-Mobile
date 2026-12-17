import { useCallback, useEffect } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { useAuth } from '../contexts/AuthContext';
import { syncAppleHealthIfConnected } from '../lib/appleHealth';

export default function AppleHealthManager() {
  const { user, onboardingComplete } = useAuth();
  const userId = user?.id;

  const sync = useCallback(() => {
    if (!userId || !onboardingComplete) return;
    void syncAppleHealthIfConnected(userId, { force: true }).catch(() => undefined);
  }, [onboardingComplete, userId]);

  useEffect(() => {
    const task = requestIdleCallback(sync);
    const subscription = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') sync();
    });
    return () => { cancelIdleCallback(task); subscription.remove(); };
  }, [sync]);

  return null;
}
