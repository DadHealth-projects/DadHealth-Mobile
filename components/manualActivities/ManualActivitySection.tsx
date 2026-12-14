import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useNavigation, type NavigationProp } from '@react-navigation/native';

import SectionHeader from '../dashboard/SectionHeader';
import SkeletonBlock from '../skeleton/SkeletonBlock';
import { useManualActivityHistory } from '../../hooks/useManualActivityHistory';
import { manualActivityLabel, type ManualActivityPillar } from '../../lib/manualActivities';
import type { AppStackParamList } from '../../navigation/AppNavigator';
import { colors } from '../../theme';

export default function ManualActivitySection({ pillar, userId, rings = false }: { pillar: ManualActivityPillar; userId?: string; rings?: boolean }) {
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  const { activities, loading, loaded } = useManualActivityHistory(userId, pillar);
  const add = () => navigation.navigate('ManualActivityLog', { pillar });
  const history = () => navigation.navigate('ManualActivityHistory', { pillar });

  return (
    <View className={rings ? 'gap-sm rounded-[24px] bg-surface p-[20px]' : 'gap-sm border-b border-border pb-lg'}>
      <View className="flex-row items-center justify-between gap-sm">
        <SectionHeader title="Manual activity" />
        <Pressable onPress={add} accessibilityRole="button" accessibilityLabel={`Log ${pillar} activity`} className="min-h-[40px] flex-row items-center gap-xs px-sm active:opacity-70">
          <Feather name="plus" size={16} color={colors.lime} />
          <Text className="font-heading-bold text-lime text-[10px] uppercase">Log</Text>
        </Pressable>
      </View>
      {loading && !loaded ? (
        <View className="gap-sm">
          <SkeletonBlock height={18} />
          <SkeletonBlock width="75%" height={18} />
        </View>
      ) : activities.length ? (
        <View className="gap-xs">
          {activities.slice(0, 3).map((activity) => (
            <View key={activity.id} className="flex-row items-center justify-between gap-sm py-xs">
              <Text className="flex-1 font-body text-white text-[14px] leading-[20px]">
                {manualActivityLabel(activity)}
              </Text>
              <Text className="font-body text-muted-text text-[12px]">{activity.activity_date}</Text>
            </View>
          ))}
        </View>
      ) : loaded ? (
        <Text className="font-body text-muted-text text-[14px]">Your logged activities will appear here.</Text>
      ) : null}
      <Pressable
        onPress={history}
        accessibilityRole="button"
        accessibilityLabel={`View ${pillar} activity history`}
        className={rings
          ? 'self-center min-h-[44px] flex-row items-center gap-xs px-xs active:opacity-70'
          : 'self-start min-h-[40px] justify-center active:opacity-70'}
      >
        <Text className={rings
          ? 'font-heading-bold text-subtle text-[13px] tracking-[2px] uppercase'
          : 'font-heading-bold text-lime text-[10px] uppercase'}>
          View activity history
        </Text>
        {rings ? <Feather name="chevron-right" size={15} color={colors.textSecondary} /> : null}
      </Pressable>
    </View>
  );
}
