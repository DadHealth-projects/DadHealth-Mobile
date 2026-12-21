import React from 'react';
import { Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import type { AppStackParamList } from '../../navigation/AppNavigator';
import GuestPage from '../../components/guest/GuestPage';
import SkeletonCard from '../../components/skeleton/SkeletonCard';
import PillButton from '../../components/ui/PillButton';
import ScreenErrorNotice from '../../components/ScreenErrorNotice';
import { colors } from '../../theme';
import CircleCard from '../../components/mockup/CircleCard';
import { dashboardIcon } from '../../lib/dashboardIcons';

type Circle = { icon?: string | null; id: string; name: string; description: string | null; visibility: 'public' | 'private' };

export default function GuestCommunity({ circles, offline, error, retry, loading }: {
  loading: boolean;
  circles: Circle[];
  offline: boolean;
  error: string | null;
  retry: () => void;
}) {
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  return (
    <GuestPage title="Community">
      <View className="gap-xs">
        <Text className="font-heading text-white text-[25px] leading-[27px] uppercase">Your Dad Circles</Text>
        <Text className="font-body text-white/75 text-[14px] leading-[19px]">Find dads going through the same chapter as you.</Text>
      </View>
      {circles.length > 0 ? (
        <View style={{ gap: 14 }}>
          {circles.map(circle => (
            <CircleCard key={circle.id} id={circle.id} name={circle.name} description={circle.description}
              visibility={circle.visibility} joined={false}
              leading={<Feather name={dashboardIcon(circle.icon ?? 'community')} size={18} color={colors.dark} />}
              onOpen={() => navigation.navigate('Login')} />
          ))}
        </View>
      ) : offline ? (
        <Text className="font-body text-subtle text-[16px]">Connect to explore Dad Circles.</Text>
      ) : error ? (
        <View className="gap-sm">
          <ScreenErrorNotice message={error} />
          <PillButton variant="secondary" label="Try again" onPress={retry} />
        </View>
      ) : loading ? (
        <View style={{ gap: 14 }}>
          {[0, 1, 2, 3].map(index => (
            <SkeletonCard key={index} lines={2} />
          ))}
        </View>
      ) : null}
      <Text className="font-body text-white/75 text-center text-[13px] leading-[18px]">Free to join. Create an account to post and reply.</Text>
    </GuestPage>
  );
}
