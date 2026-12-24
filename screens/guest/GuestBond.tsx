import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import type { AppStackParamList } from '../../navigation/AppNavigator';
import GuestPage from '../../components/guest/GuestPage';
import BodyActionCard from '../../components/body/BodyActionCard';
import { colors } from '../../theme';

export default function GuestBond() {
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  return (
    <GuestPage title="Bond">
      {showSignup => <>
        <View className="gap-sm rounded-[24px] bg-lime p-[20px]">
          <Text className="font-heading-bold text-dark text-[11px] tracking-label uppercase">Present Dad Mode</Text>
          <Text className="font-heading text-dark text-[21px] leading-[24px] uppercase mt-xs">60 minutes. Phone down. Just you and them.</Text>
          <Text className="font-body text-dark text-[14px] leading-[18px] mt-sm">Sign in to use the timer and log time together towards your Bond score.</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => navigation.navigate('Login')}
            className="flex-row items-center justify-center gap-xs rounded-full bg-dark py-[14px] px-[20px] mt-sm">
            <Text className="font-heading-bold text-lime text-[13px] tracking-label uppercase">Sign in to start</Text>
            <Feather name="arrow-right" size={15} color={colors.lime} />
          </Pressable>
        </View>
        <BodyActionCard eyebrow="Cook Together" title="This week's recipe" icon="coffee"
          description="Sign in for a kids’ recipe you can make together tonight." onPress={() => navigation.navigate('Login')} />
        <BodyActionCard eyebrow="Dad Days" title="Ideas for your next day out" icon="sun"
          description="Sign up to search by your child’s age and your budget." onPress={showSignup} />
        <BodyActionCard eyebrow="Bond Milestones" title="Moments that matter" icon="heart"
          description="Save notes and photos of the moments you share, from first bike rides to bedtime laughs."
          onPress={showSignup} />
      </>}
    </GuestPage>
  );
}
