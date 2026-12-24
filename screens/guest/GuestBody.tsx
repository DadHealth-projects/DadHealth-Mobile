import React from 'react';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import type { AppStackParamList } from '../../navigation/AppNavigator';
import BodyActionCard from '../../components/body/BodyActionCard';
import GuestPage from '../../components/guest/GuestPage';

export default function GuestBody() {
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  return (
    <GuestPage title="Body">
      {showSignup => <>
        <BodyActionCard eyebrow="Weekly workout" title="This week's workout" icon="play"
          description="A new workout every Monday. Sign in for this week’s workout."
          onPress={() => navigation.navigate('Login')} />
        <BodyActionCard eyebrow="AI Workout" title="Built around your day" icon="ai"
          description="Choose how long you have, what equipment you’ve got and what you want to work on."
          onPress={showSignup} />
        <BodyActionCard eyebrow="Meal Planner" title="Plan your week" icon="shopping-cart"
          description="Get five days of meals and a shopping list to match your goals."
          onPress={showSignup} />
        <BodyActionCard eyebrow="Calorie calculator" title="Know your number" icon="calculator"
          description="Find the daily calories your body needs to perform, recover and feel like yourself."
          actionLabel="Calculate" onPress={() => navigation.navigate('Login')} />
      </>}
    </GuestPage>
  );
}
