import MessageModal from '../../components/ui/MessageModal';
import React from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import LimeButton from '../../components/LimeButton';
import PillButton from '../../components/ui/PillButton';
import type { OnboardingProgress } from '../../hooks/useOnboardingProgress';
import { GOALS } from '../../lib/onboarding';
import type { AppStackParamList } from '../../navigation/AppNavigator';
import { colors } from '../../theme';

type Props = {
  navigation?: NativeStackNavigationProp<AppStackParamList, 'OnboardingGoals'>;
  onContinue?: () => void;
  onBack?: () => void;
  progress: OnboardingProgress;
};

export default function OnboardingGoalsScreen({ navigation, progress, onContinue, onBack }: Props) {
  const { goals } = progress.choices;
  const selectedGoal = goals.length === 1 ? goals[0] : undefined;
  const canContinue = progress.ready && GOALS.some(goal => goal.title === selectedGoal);

  return (
    <SafeAreaView edges={onContinue ? ['bottom'] : undefined} style={{ flex: 1, backgroundColor: colors.dark }}>
      <ScrollView
        contentContainerClassName="px-lg pt-lg pb-lg gap-lg"
        showsVerticalScrollIndicator={false}
      >
        <View className="flex-row gap-xs mb-sm">
          <View className="h-[6px] flex-1 rounded-full bg-lime" />
          <View className="h-[6px] flex-1 rounded-full bg-lime" />
          <View className="h-[6px] flex-1 rounded-full bg-border" />
          <View className="h-[6px] flex-1 rounded-full bg-border" />
        </View>
        <View className="gap-sm">
          <Text className="font-heading-semibold text-lime text-[13px] tracking-label uppercase">
            Your focus
          </Text>
          <Text accessibilityRole="header" className="font-heading text-white text-[36px] leading-[38px] uppercase">
            What brings you here?
          </Text>
          <Text className="font-body text-subtle text-[15px] leading-[21px]">
            Choose the one that feels most important right now.
          </Text>
        </View>

        <View className="gap-sm">
          {GOALS.map(goal => {
            const selected = selectedGoal === goal.title;
            return (
              <Pressable key={goal.title}
                  className={'flex-row gap-md items-start rounded-card border p-lg ' + (selected ? 'border-lime bg-lime/10' : 'border-border bg-card')}
                  onPress={() => progress.change({ goals: [goal.title] })}
                  disabled={!progress.ready}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                >
                    <Text className="text-[28px] leading-[32px]">{goal.icon}</Text>
                    <View className="flex-1">
                      <Text className={`font-heading-bold text-[20px] leading-[22px] uppercase ${selected ? 'text-lime' : 'text-white'}`}>{goal.title}</Text>
                      <Text className="font-body text-muted-text text-[14px] leading-[19px] mt-xs">{goal.sub}</Text>
                    </View>
              </Pressable>
            );
          })}
        </View>
      <View className="gap-sm pt-sm">

        {progress.ready ? <MessageModal title="Account setup" message={progress.error} /> : progress.error ? (
          <Text className="font-body text-[#F87171] text-[14px] leading-[20px]">{progress.error}</Text>
        ) : null}
        {!progress.ready && progress.error ? (
          <LimeButton label="Retry" onPress={progress.retry} />
        ) : <LimeButton
          label="Continue"
          onPress={() => { if (canContinue) { if (onContinue) onContinue(); else navigation?.navigate('OnboardingCustody'); } }}
          disabled={!canContinue}
        />}
        <PillButton
          label="Back"
          variant="secondary" shape="button"
          onPress={() => onBack ? onBack() : navigation?.goBack()}
        />
      </View>
      </ScrollView>
    </SafeAreaView>
  );
}
