import { useCallback, useEffect } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import type { NavigationContainerRef } from '@react-navigation/native';

import { useAuth } from '../contexts/AuthContext';
import {
  attachPushNavigation,
  setPushNavigationLifecycleReady,
} from '../lib/pushNotifications';
import type { AppStackParamList } from '../navigation/AppNavigator';

type Props = {
  navigationRef: NavigationContainerRef<AppStackParamList>;
};

export default function DeepLinkManager({ navigationRef }: Props) {
  const { user, onboardingComplete } = useAuth();
  const updatePushReadiness = useCallback(() => {
    attachPushNavigation(navigationRef);
    const navigationReady = navigationRef.isReady();
    const appDestinationReady = !user || onboardingComplete === true;
    setPushNavigationLifecycleReady(
      navigationReady && appDestinationReady,
      Boolean(user && onboardingComplete === true),
    );
  }, [navigationRef, onboardingComplete, user]);

  useEffect(() => {
    updatePushReadiness();

    const unsubscribeNavigation = navigationRef.addListener('state', () => {
      updatePushReadiness();
    });

    return () => {
      unsubscribeNavigation();
      setPushNavigationLifecycleReady(false, false);
    };
  }, [navigationRef, updatePushReadiness]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state !== 'active') return;
      updatePushReadiness();
    });
    return () => subscription.remove();
  }, [updatePushReadiness]);

  return null;
}
