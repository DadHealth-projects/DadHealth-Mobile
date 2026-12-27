import DailyHealthDataScreen from '../screens/subscreens/DailyHealthDataScreen';
import ImportedWorkoutsScreen from '../screens/subscreens/ImportedWorkoutsScreen';
import BlockedAccountsScreen from '../screens/subscreens/BlockedAccountsScreen';
import NotificationsScreen from '../screens/subscreens/NotificationsScreen';
import React from 'react';
import { useAuth } from '../contexts/AuthContext';
import {
  OnboardingProgressProvider,
} from '../contexts/OnboardingProgressContext';
import { View } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import type { NavigatorScreenParams } from '@react-navigation/native';

import BottomTabNavigator, { type BottomTabsParamList } from './BottomTabNavigator';
import LoginScreen from '../screens/subscreens/LoginScreen';
import ProfileScreen from '../screens/subscreens/ProfileScreen';
import SettingsScreen from '../screens/subscreens/SettingsScreen';
import OnboardingFlowScreen from '../screens/subscreens/OnboardingFlowScreen';
import LegacyScoreRedirect from '../screens/subscreens/ProgressScreen';
import ActiveWorkoutScreen from '../screens/subscreens/ActiveWorkoutScreen';
import AIWorkoutScreen from '../screens/subscreens/AIWorkoutScreen';
import MealPlannerScreen from '../screens/subscreens/MealPlannerScreen';
import TDEECalculatorScreen from '../screens/subscreens/TDEECalculatorScreen';
import BreathingSessionScreen from '../screens/subscreens/BreathingSessionScreen';
import JournalScreen from '../screens/subscreens/JournalScreen';
import TherapistDirectoryScreen from '../screens/subscreens/TherapistDirectoryScreen';
import DadDaysSearchScreen from '../screens/subscreens/DadDaysSearchScreen';
import MilestoneTrackerScreen from '../screens/subscreens/MilestoneTrackerScreen';
import CookTogetherScreen from '../screens/subscreens/CookTogetherScreen';
import CreateCommunityPostScreen from '../screens/subscreens/CreateCommunityPostScreen';
import CommunityPostThreadScreen from '../screens/subscreens/CommunityPostThreadScreen';
import CommunityFeedScreen from '../screens/subscreens/CommunityFeedScreen';
import NotificationSettingsScreen from '../screens/subscreens/NotificationSettingsScreen';
import PrivacySecurityScreen from '../screens/subscreens/PrivacySecurityScreen';
import TermsPrivacyScreen from '../screens/subscreens/TermsPrivacyScreen';
import HealthPermissionsScreen from '../screens/subscreens/HealthPermissionsScreen';
import WeightUnitScreen from '../screens/subscreens/WeightUnitScreen';
import ProSubscriptionScreen from '../screens/subscreens/ProSubscriptionScreen';
import WeeklyChallengeScreen from '../screens/subscreens/WeeklyChallengeScreen';
import ManualActivityLogScreen from '../screens/subscreens/ManualActivityLogScreen';
import ManualStepsScreen from '../screens/subscreens/ManualStepsScreen';
import ManualWeightScreen from '../screens/subscreens/ManualWeightScreen';
import ManualActivityHistoryScreen from '../screens/subscreens/ManualActivityHistoryScreen';
import type { ManualActivityPillar } from '../lib/manualActivities';
import { colors } from '../theme';

export type AppStackParamList = {
  Tabs: NavigatorScreenParams<BottomTabsParamList> | undefined;
  Login: { mode: 'signup' } | undefined;
  Profile: undefined;
  Settings: undefined;
  Welcome: undefined;
  OnboardingGoals: undefined;
  OnboardingCustody: undefined;
  Progress: undefined;
  ActiveWorkout: { workoutId?: string; notificationOperation?: string } | undefined;
  AIWorkout: { workoutId?: string } | undefined;
  MealPlanner: undefined;
  TDEECalculator: undefined;
  BreathingSession: {notificationOperation?: string} | undefined;
  Journal: { planPrompt?: { owner: string; planId: string; actionId: string; prompt: string }; openEditor?: boolean; notificationOperation?: string } | undefined;
  TherapistDirectory: undefined;
  DadDaysSearch: undefined;
  MilestoneTracker: undefined;
  CookTogether: {
    weeklyOnly: true;
    recipeId?: string;
    unavailableMessage?: string;
  } | undefined;

  CreateCommunityPost: { circleId?: string } | undefined;
  CommunityPostThread: { postId: string; notificationOperation?: string };
  CommunityFeed: { circleId?: string } | undefined;
  Notifications: undefined;
  NotificationSettings: undefined;
  BlockedAccounts: undefined;
  PrivacySecurity: undefined;
  GuestTabs: undefined;
  RecoverySettings: undefined;
  RecoveryPrivacy: undefined;
  RecoveryHealth: undefined;
  RecoveryTerms: undefined;
  MembershipRecovery: undefined;
  TermsPrivacy: undefined;
  HealthPermissions: undefined;
  WeightUnit: undefined;
  ProSubscription: { source: string; context?: string; feature?: string; notificationOperation?: string } | undefined;
  WeeklyChallenge: { challengeId: string };
  ManualActivityLog: { pillar: ManualActivityPillar };
  DailyHealthData: undefined;
  ImportedWorkouts: undefined;
  ManualSteps: undefined;
  ManualWeight: undefined;
  ManualActivityHistory: { pillar: ManualActivityPillar };
};

const Stack = createNativeStackNavigator<AppStackParamList>();

const stackLayout: NonNullable<React.ComponentProps<typeof Stack.Navigator>['layout']> = ({ state, children }) => (
  <View style={{ flex: 1, backgroundColor: colors.dark }}>
    <View style={{ flex: 1 }}>{children}</View>

  </View>
);

export default function AppNavigator({
  initialRouteName = 'Tabs',
  membershipRecovery = false,
  onMembershipVerified,
}: {
  initialRouteName?: keyof AppStackParamList;
  membershipRecovery?: boolean;
  onMembershipVerified?: (owner: string, periodEnd: string | null) => void;
}) {
  const { user } = useAuth();
  const setupOwner = initialRouteName === 'Welcome' ? user?.id : undefined;
  return (
    <OnboardingProgressProvider owner={setupOwner}>
    <Stack.Navigator
      layout={stackLayout}
      initialRouteName={membershipRecovery ? 'MembershipRecovery' : initialRouteName}
      screenOptions={{
        headerShown: false,
        animation: 'slide_from_right',
        contentStyle: {
          backgroundColor: colors.dark,
        },
      }}
    >
      {/* Distinct names prevent retained routes surviving a change of access. */}
      {initialRouteName === 'GuestTabs' ? (
        <Stack.Group navigationKey="guest">
          <Stack.Screen name="GuestTabs" component={BottomTabNavigator} />
          <Stack.Screen name="Login" component={LoginScreen} />
          <Stack.Screen name="TermsPrivacy" component={TermsPrivacyScreen} />
        </Stack.Group>
      ) : membershipRecovery || initialRouteName === 'Welcome' ? (
        <Stack.Group navigationKey={membershipRecovery ? 'recovery' : 'setup'}>
          {membershipRecovery ? <Stack.Screen name="MembershipRecovery" options={{ gestureEnabled: false }}>
            {() => <ProSubscriptionScreen membershipRecovery onMembershipVerified={onMembershipVerified} />}
          </Stack.Screen> : (
            <Stack.Screen name="Welcome" component={OnboardingFlowScreen} options={{ animation: 'none', gestureEnabled: false }} />
          )}
          <Stack.Screen name="RecoverySettings">
            {() => <SettingsScreen membershipRecovery />}
          </Stack.Screen>
          <Stack.Screen name="RecoveryPrivacy" component={PrivacySecurityScreen} />
          <Stack.Screen name="RecoveryHealth">
            {() => <HealthPermissionsScreen disconnectOnly />}
          </Stack.Screen>
          <Stack.Screen name="RecoveryTerms" component={TermsPrivacyScreen} options={{ presentation: 'card' }} />
          {user ? <Stack.Screen name="TherapistDirectory">
            {() => <TherapistDirectoryScreen restricted />}
          </Stack.Screen> : null}
        </Stack.Group>
      ) : (
      <>
      <Stack.Screen
        name="Progress"
        component={LegacyScoreRedirect}
        options={{
          presentation: 'card',
          animation: 'slide_from_right',
          gestureEnabled: true,
        }}
      />
      <Stack.Screen
        name="ActiveWorkout"
        component={ActiveWorkoutScreen}
        options={{
          presentation: 'card',
          animation: 'slide_from_right',
          gestureEnabled: true,
        }}
      />
      <Stack.Screen
        name="AIWorkout"
        component={AIWorkoutScreen}
        options={{
          presentation: 'card',
          animation: 'slide_from_right',
          gestureEnabled: true,
        }}
      />
      <Stack.Screen
        name="MealPlanner"
        component={MealPlannerScreen}
        options={{ presentation: 'card', animation: 'slide_from_right', gestureEnabled: true }}
      />
      <Stack.Screen
        name="TDEECalculator"
        component={TDEECalculatorScreen}
        options={{ presentation: 'card', animation: 'slide_from_right', gestureEnabled: true }}
      />
      <Stack.Screen
        name="BreathingSession"
        component={BreathingSessionScreen}
        options={{ presentation: 'card', animation: 'slide_from_right', gestureEnabled: true }}
      />
      <Stack.Screen
        name="Journal"
        component={JournalScreen}
        options={{ presentation: 'card', animation: 'slide_from_right', gestureEnabled: true }}
      />
      {user ? <Stack.Screen
        name="TherapistDirectory"
        component={TherapistDirectoryScreen}
        options={{ presentation: 'card', animation: 'slide_from_right', gestureEnabled: true }}
      /> : null}
      <Stack.Screen
        name="DadDaysSearch"
        component={DadDaysSearchScreen}
        options={{ presentation: 'card', animation: 'slide_from_right', gestureEnabled: true }}
      />
        <Stack.Screen
          name="MilestoneTracker"
        component={MilestoneTrackerScreen}
        options={{ presentation: 'card', animation: 'slide_from_right', gestureEnabled: true }}
        />
        <Stack.Screen
          name="CookTogether"
          component={CookTogetherScreen}
          options={{ presentation: 'card', animation: 'slide_from_right', gestureEnabled: true }}
        />
        <Stack.Screen
          name="CreateCommunityPost"
          component={CreateCommunityPostScreen}
          options={{ presentation: 'card', animation: 'slide_from_bottom', gestureEnabled: true }}
        />
        <Stack.Screen
          name="CommunityPostThread"
          component={CommunityPostThreadScreen}
          options={{ presentation: 'card', animation: 'slide_from_right', gestureEnabled: true }}
        />
        <Stack.Screen
          name="CommunityFeed"
          component={CommunityFeedScreen}
          options={{ presentation: 'card', animation: 'slide_from_right', gestureEnabled: true }}
        />
        <Stack.Screen
          name="Notifications"
        component={NotificationsScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="NotificationSettings"
          component={NotificationSettingsScreen}
          options={{ presentation: 'card', animation: 'slide_from_right', gestureEnabled: true }}
        />
        <Stack.Screen name="BlockedAccounts" component={BlockedAccountsScreen} options={{ presentation: 'card' }} />
      <Stack.Screen
          name="PrivacySecurity"
          component={PrivacySecurityScreen}
          options={{ presentation: 'card', animation: 'slide_from_right', gestureEnabled: true }}
        />
        <Stack.Screen
          name="TermsPrivacy"
          component={TermsPrivacyScreen}
          options={{ presentation: 'card', animation: 'slide_from_right', gestureEnabled: true }}
        />
        <Stack.Screen
          name="HealthPermissions"
          component={HealthPermissionsScreen}
          options={{ presentation: 'card', animation: 'slide_from_right', gestureEnabled: true }}
        />
      <Stack.Screen
          name="WeightUnit"
          component={WeightUnitScreen}
          options={{ presentation: 'card', animation: 'slide_from_right', gestureEnabled: true }}
        />
        <Stack.Screen
          name="ProSubscription"
          component={ProSubscriptionScreen}
          options={{ presentation: 'card', animation: 'slide_from_right', gestureEnabled: true }}
        />
        <Stack.Screen
          name="WeeklyChallenge"
          component={WeeklyChallengeScreen}
          options={{ presentation: 'card', animation: 'slide_from_right', gestureEnabled: true }}
        />
      {/* Main application */}
      <Stack.Screen
        name="Tabs"
        component={BottomTabNavigator}
      />
      <Stack.Screen name="DailyHealthData" component={DailyHealthDataScreen}
        options={{ presentation: 'card', animation: 'slide_from_right', gestureEnabled: true }} />
      <Stack.Screen name="ImportedWorkouts" component={ImportedWorkoutsScreen}
        options={{ presentation: 'card', animation: 'slide_from_right', gestureEnabled: true }} />
      <Stack.Screen
        name="ManualSteps"
        component={ManualStepsScreen}
        options={{ presentation: 'card', animation: 'slide_from_right', gestureEnabled: true }}
      />
      <Stack.Screen
        name="ManualWeight"
        component={ManualWeightScreen}
        options={{ presentation: 'card', animation: 'slide_from_right', gestureEnabled: true }}
      />
      <Stack.Screen
        name="ManualActivityLog"
        component={ManualActivityLogScreen}
        options={{ presentation: 'card', animation: 'slide_from_right', gestureEnabled: true }}
      />
      <Stack.Screen
        name="ManualActivityHistory"
        component={ManualActivityHistoryScreen}
        options={{ presentation: 'card', animation: 'slide_from_right', gestureEnabled: true }}
      />

      {/* Drop guest login history when a member signs in. */}
      {!user ? <Stack.Screen
        name="Login"
        component={LoginScreen}
        options={{
          presentation: 'card',
          animation: 'slide_from_right',
          gestureEnabled: true,
        }}
      /> : null}

      {/* Account */}
      <Stack.Screen
        name="Profile"
        component={ProfileScreen}
        options={{
          presentation: 'card',
          animation: 'slide_from_right',
          gestureEnabled: true,
        }}
      />

      {/* Settings (placeholder) */}
      <Stack.Screen
        name="Settings"
        component={SettingsScreen}
        options={{
          presentation: 'card',
          animation: 'slide_from_right',
          gestureEnabled: true,
        }}
      />
      </>
      )}
    </Stack.Navigator>
    </OnboardingProgressProvider>
  );
}
