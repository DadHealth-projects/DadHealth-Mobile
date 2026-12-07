import { MindResetProvider } from './MindResetContext';
import MindResetControls from '../components/MindResetControls';
import React from 'react';
import * as NativeSplashScreen from 'expo-splash-screen';
import { Text, View } from 'react-native';
import LimeButton from '../components/LimeButton';
import type { NavigationContainerRef } from '@react-navigation/native';

import { useAuth } from './AuthContext';
import AppNavigator, { type AppStackParamList } from '../navigation/AppNavigator';
import BiometricEnrollmentModal from '../components/BiometricEnrollmentModal';
import DeepLinkManager from '../components/DeepLinkManager';
import Splash from '../components/Splash';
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
  const isOnboarding = onboardingComplete === false;
  const waitingForSession = loading || (session && onboardingLoading);
  return (
    <UpgradeMomentProvider navigationRef={navigationRef}>
    <MindResetProvider key={session?.user.id ?? 'signed-out'} owner={session?.user.id}>
    <View className="flex-1" onLayout={hideNativeSplash}>
            {waitingForSession ? <Splash /> : session && accountDeletionPending ? (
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
            onPress={() => void signOut()}
          />
        </View>
      ) : session && onboardingComplete === null ? (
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
        <>
          <AppNavigator
            key={`${session.user.id}:${isOnboarding ? 'onboarding' : 'tabs'}`}
            initialRouteName={isOnboarding ? 'Welcome' : 'Tabs'}
          />
          <DeepLinkManager navigationRef={navigationRef} />

          {pendingBiometricEnrollment && <BiometricEnrollmentModal />}
        </>
      )}
      {session && !waitingForSession && !accountDeletionPending && onboardingComplete === true ? <MindResetControls navigationRef={navigationRef} /> : null}
    </View>
    </MindResetProvider>
    </UpgradeMomentProvider>
  );
}
