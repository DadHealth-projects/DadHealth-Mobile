import React, { memo } from 'react';
import { Feather } from '@expo/vector-icons';
import { Pressable, Text, View } from 'react-native';

import SectionLabel from '../ui/SectionLabel';
import Surface from '../ui/Surface';
import { colors } from '../../theme';

type TodayWorkoutCardProps = {
  title: string;
  detail: string;
  hasWorkout: boolean;
  onPress: () => void;
};

/** This week's free workout, in the Rings Body card pattern (title, detail, round play action). */
function TodayWorkoutCard({
  title,
  detail,
  hasWorkout,
  onPress,
}: TodayWorkoutCardProps) {
  const actionLabel = hasWorkout
  ? 'Start workout'
  : 'Explore workouts';

  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={actionLabel} accessibilityHint={`${title}. ${detail}`} className="active:opacity-85">
      <Surface className="flex-row items-center gap-md">
        <View className="flex-1 gap-xs">
          <SectionLabel>Today's workout</SectionLabel>
          <Text className="font-heading text-white text-[24px] leading-[27px] uppercase">
            {title}
          </Text>
          <Text className="font-body text-subtle text-[14px] leading-[20px]">
            {detail}
          </Text>
        </View>
        <View className="h-[52px] w-[52px] items-center justify-center rounded-full bg-lime">
          <Feather name={hasWorkout ? 'play' : 'arrow-right'} size={22} color={colors.dark} />
        </View>
      </Surface>
    </Pressable>
  );
}

export default memo(TodayWorkoutCard);
