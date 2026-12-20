import React from 'react';
import { Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';

import StackHeader from '../../components/ui/StackHeader';
import StackScreen from '../../components/ui/StackScreen';
import Surface from '../../components/ui/Surface';
import { useAuth } from '../../contexts/AuthContext';
import { useImportedWorkouts } from '../../hooks/useImportedWorkouts';
import type { StoredImportedWorkout } from '../../lib/importedWorkouts';

export default function ImportedWorkoutsScreen() {
  const { user } = useAuth();
  const navigation = useNavigation();
  const { rows } = useImportedWorkouts(user?.id);

  const groups = new Map<string, StoredImportedWorkout[]>();

  for (const workout of rows ?? []) {
    const date = new Date(workout.started_at).toLocaleDateString('en-GB', {
      timeZone: 'Europe/London',
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    });
    const group = groups.get(date) ?? [];
    group.push(workout);
    groups.set(date, group);
  }

  return (
    <StackScreen
      header={
        <StackHeader
          title="Imported workouts"
          onBack={() => navigation.goBack()}
        />
      }
    >
      {Array.from(groups.entries()).map(([date, workouts]) => (
        <View key={date} className="gap-sm">
          <Text className="font-heading-semibold text-subtle text-[13px]">
            {date}
          </Text>
          <Surface className="gap-sm">
            {workouts.map((workout, index) => {
              const timeLabel = new Date(workout.started_at).toLocaleTimeString('en-GB', {
                timeZone: 'Europe/London',
                hour: '2-digit',
                minute: '2-digit',
              });
              const durationLabel = workout.duration_seconds < 60
                ? `${workout.duration_seconds} sec`
                : `${Math.round(workout.duration_seconds / 60)} min`;

              return (
                <View
                  key={`${workout.provider}:${workout.native_record_id}`}
                  className={index === 0 ? 'gap-[4px]' : 'gap-[4px] border-t border-track pt-md'}
                >
                  <View className="flex-row items-center justify-between gap-sm">
                    <Text className="font-heading-semibold text-white text-[15px] flex-1">
                      {workout.activity_type}
                    </Text>
                    <Text className="font-heading-semibold text-white text-[14px]">
                      {durationLabel}
                    </Text>
                  </View>
                  <Text className="font-body text-subtle text-[12px]">
                    {timeLabel} · {workout.provider === 'apple_health'
                      ? 'Apple Health'
                      : 'Health Connect'}
                  </Text>
                </View>
              );
            })}
          </Surface>
        </View>
      ))}
      {rows?.length === 0 ? (
        <Text className="font-body text-subtle text-[14px]">
          No imported workouts this week.
        </Text>
      ) : null}
    </StackScreen>
  );
}
