import React from 'react';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import type { AppStackParamList } from '../../navigation/AppNavigator';
import BodyActionCard from '../../components/body/BodyActionCard';
import GuestPage from '../../components/guest/GuestPage';
import GuestProPreview from '../../components/guest/GuestProPreview';

export default function GuestBody() {
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  return (
    <GuestPage title="Body">
      {showSignup => <>
        <BodyActionCard eyebrow="Free this week" title="This week's workout" icon="play"
          description="A new free workout every Monday. Sign in for this week’s workout."
          onPress={() => navigation.navigate('Login')} />
        <GuestProPreview label="AI Workout" title="Built around your day"
          description="Plan a workout around your time and equipment."
          preview={require('../../assets/body-ai-workout-blurred-preview.png')} onPress={showSignup} />
        <GuestProPreview label="Meal Planner" title="Eat like you train"
          description="Plan your meals for the week ahead."
          preview={require('../../assets/body-meal-planner-blurred-preview.png')} onPress={showSignup} />
        <BodyActionCard eyebrow="Calorie calculator" title="Know your number" icon="calculator"
          description="Find the daily calories your body needs to perform, recover and feel like yourself."
          actionLabel="Calculate" onPress={() => navigation.navigate('Login')} />
      </>}
    </GuestPage>
  );
}
