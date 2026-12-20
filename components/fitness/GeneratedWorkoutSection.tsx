import React from 'react';
import { Text, View } from 'react-native';

import type { FitnessWorkout } from '../../hooks/useFitnessLibrary';
import LimeButton from '../LimeButton';
import TagPill from '../dashboard/TagPill';

const EQUIPMENT_LABEL = {
  none: 'No equipment',
  dumbbells: 'Dumbbells',
  full_gym: 'Full gym',
} as const;

const FOCUS_LABEL = {
  full_body: 'Full body',
  upper: 'Upper body',
  lower: 'Lower body',
  core: 'Core',
} as const;

export default function GeneratedWorkoutSection({
  workout,
  onOpen,
}: {
  workout: FitnessWorkout;
  onOpen: () => void;
}) {
  return (
    <View className="gap-md rounded-[24px] border border-lime/20 bg-surface p-[20px]">
      <View className="flex-row items-center justify-between gap-sm">
        <Text className="font-heading-bold text-lime text-[11px] tracking-label uppercase">
          Workout ready
        </Text>
        <TagPill label={`${workout.exercises.length} ${workout.exercises.length === 1 ? "move" : "moves"}`} tone="outline" />
      </View>
      <Text className="font-heading text-white text-[30px] leading-[32px] uppercase">
        {workout.title}
      </Text>
      <View className="flex-row flex-wrap gap-sm">
        <TagPill label={`${workout.duration_mins} min`} />
        <TagPill label={EQUIPMENT_LABEL[workout.equipment] ?? 'No equipment'} />
        <TagPill label={FOCUS_LABEL[workout.focus] ?? 'Full body'} />
      </View>
      <View className="gap-sm">
        {workout.exercises.slice(0, 3).map((exercise, index) => (
          <View
            key={`${exercise.name}-${index}`}
            style={{
                paddingHorizontal: 12,
                paddingVertical: 10,
                columnGap: 12,
                minHeight: 52,
              }}
              className="flex-row items-center rounded-[16px] bg-surface-raised"
          >
            <View className="h-[32px] w-[32px] shrink-0 rounded-full bg-lime/10 items-center justify-center">
              <Text className="font-heading text-lime text-[13px]">{index + 1}</Text>
            </View>
            <Text className="font-heading-bold text-white text-[14px] leading-[20px] uppercase flex-1">
              {exercise.name}
            </Text>
          </View>
        ))}
      </View>
      {workout.exercises.length > 3 ? (
        <Text className="font-body text-tertiary-text text-[14px]">
          +{workout.exercises.length - 3} more {workout.exercises.length - 3 === 1 ? "move" : "moves"} in the full workout
        </Text>
      ) : null}
      <LimeButton label="View workout" onPress={onOpen} />
    </View>
  );
}
