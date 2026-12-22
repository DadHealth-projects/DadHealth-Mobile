import { MindResetProvider } from './MindResetContext';
import MindResetControls from '../components/MindResetControls';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as NativeSplashScreen from 'expo-splash-screen';
import { Text, View } from 'react-native';
import LimeButton from '../components/LimeButton';
import type { NavigationContainerRef } from '@react-navigation/native';

import { useAuth } from './AuthContext';
import AppNavigator, { type AppStackParamList } from '../navigation/AppNavigator';
import BiometricEnrollmentModal, { BiometricPresentationContext } from '../components/BiometricEnrollmentModal';
import DeepLinkManager from '../components/DeepLinkManager';
import Splash from '../components/Splash';
import GlobalConnectivityToast from '../components/GlobalConnectivityToast';
import { UpgradeMomentProvider } from './UpgradeMomentContext';

let nativeSplashHidden = false;
function hideNativeSplash() {
  if (nativeSplashHidden) return;
  nativeSplashHidden = true;
  void NativeSplashScreen.hideAsync().catch(() => undefined);
}

export default function RootNavigator({
  navigationRef,
}: {
  navigationRef: NavigationContainerRef<AppStackParamList>;
}) {
    const {
    loading,
    session,
    onboardingComplete,
    onboardingLoading,
    accountDeletionPending,
    signOut,
    pendingBiometricEnrollment,
    refreshOnboarding,
  } = useAuth();
  const [deletionNoticeOwner, setDeletionNoticeOwner] =
    useState<string | null>(null);
  const [deletionNoticeDismissed, setDeletionNoticeDismissed] = useState(false);
  const [finishingDeletion, setFinishingDeletion] = useState(false);
  const finishingRef = useRef(false);
  const currentSession = useRef(session);
  currentSession.current = session;

  const sessionOwner = session?.user.id ?? null;
  const showDeletionNotice = accountDeletionPending ||
    Boolean(deletionNoticeOwner &&
      (!sessionOwner || sessionOwner === deletionNoticeOwner));

  useLayoutEffect(() => {
    if (accountDeletionPending && sessionOwner) {
      if (deletionNoticeOwner !== sessionOwner) {
        setDeletionNoticeDismissed(false);
        setDeletionNoticeOwner(sessionOwner);
      }
    } else if (sessionOwner && deletionNoticeOwner &&
               sessionOwner !== deletionNoticeOwner) {
      setDeletionNoticeOwner(null);
      setDeletionNoticeDismissed(false);
    }
  }, [accountDeletionPending, sessionOwner, deletionNoticeOwner]);

  const finishDeletionNotice = async () => {
    if (finishingRef.current) return;
    finishingRef.current = true;
    setFinishingDeletion(true);

    try {
      const activeSession = currentSession.current;
      if (activeSession &&
          activeSession.user.id === deletionNoticeOwner) {
        await signOut();
      }
      setDeletionNoticeDismissed(true);
    } finally {
      finishingRef.current = false;
      setFinishingDeletion(false);
    }
  };

  useEffect(() => {
    if (showDeletionNotice && deletionNoticeDismissed &&
        !session && !accountDeletionPending && !finishingDeletion) {
      setDeletionNoticeOwner(null);
      setDeletionNoticeDismissed(false);
    }
  }, [
    showDeletionNotice, deletionNoticeDismissed, session,
    accountDeletionPending, finishingDeletion,
  ]);

  const [dashboardBusy, setDashboardBusy] = useState(false);
  const [biometricOwner, setBiometricOwner] = useState<string | null>(null);
  const isOnboarding = onboardingComplete === false;
  const waitingForSession =
  loading ||
  (session && onboardingLoading && onboardingComplete === null);
  const owner = session?.user.id;
  const biometricVisible = Boolean(owner && pendingBiometricEnrollment && !waitingForSession
    && !showDeletionNotice && onboardingComplete === true && !dashboardBusy
    && (!biometricOwner || biometricOwner === owner));
  // A completed enrollment can still own the native presentation during dismissal.
  const modalOwner = biometricOwner ?? (biometricVisible ? owner : null);
  return (
    <UpgradeMomentProvider navigationRef={navigationRef}>
    <MindResetProvider key={session?.user.id ?? 'signed-out'} owner={session?.user.id}>
    <View className="flex-1" onLayout={hideNativeSplash}>
            {showDeletionNotice ? (
        <View className="flex-1 bg-dark px-lg items-center justify-center gap-lg">
          <Text className="font-heading-bold text-white text-[24px] text-center">
            Account deletion
          </Text>
          <Text
            accessibilityRole="alert"
            className="font-body text-white text-[16px] leading-[24px] text-center"
          >
            Your account is no longer available because a deletion request
            has been accepted. You cannot continue using this account.
          </Text>
          <Text className="font-body text-white text-[14px] text-center">
            Contact privacy support if you need help with your request.
          </Text>
          <LimeButton
            label="Return to sign in"
            onPress={() => void finishDeletionNotice()}
          />
        </View>
      ) : waitingForSession ? <Splash /> : session && onboardingComplete === null ? (
        <View className="flex-1 bg-dark px-lg items-center justify-center gap-lg">
          <Text
            accessibilityRole="alert"
            className="font-body text-white text-[16px] leading-[24px] text-center"
          >
            We couldn’t load your setup progress. Check your connection and try again.
          </Text>
          <LimeButton
            label="Try again"
            onPress={() => void refreshOnboarding()}
          />
        </View>
      ) : !session ? (
        <>
          <AppNavigator key="tabs" initialRouteName="Tabs" />
          <DeepLinkManager navigationRef={navigationRef} />
        </>
      ) : (
        <BiometricPresentationContext.Provider value={{ presented: Boolean(modalOwner), setDashboardBusy }}>
          <AppNavigator
            key={`${session.user.id}:${isOnboarding ? 'onboarding' : 'tabs'}`}
            initialRouteName={isOnboarding ? 'Welcome' : 'Tabs'}
          />
          <DeepLinkManager navigationRef={navigationRef} />
        </BiometricPresentationContext.Provider>
      )}
      {session && !waitingForSession && !showDeletionNotice && onboardingComplete === true ? <MindResetControls navigationRef={navigationRef} /> : null}
      <GlobalConnectivityToast />
    </View>
    </MindResetProvider>
      {modalOwner && (
        <BiometricEnrollmentModal key={modalOwner} visible={biometricVisible}
          onShow={() => setBiometricOwner(modalOwner)}
          onDismiss={() => setBiometricOwner(current => current === modalOwner ? null : current)} />
      )}
    </UpgradeMomentProvider>
  );
}
