import React, { memo } from 'react';
import { Feather } from '@expo/vector-icons';
import { Pressable, Text, View } from 'react-native';

import { colors } from '../../theme';

type ChallengeCardProps = {
  challenge: { title: string; participants_count: number } | null;
  onOpenChallenge?: () => void;
};

/** Web "THIS WEEK'S CHALLENGE", as a row in Today's "This week" group, including its fallback wording. */
function ChallengeCard({ challenge, onOpenChallenge }: ChallengeCardProps) {
  const participantCount = challenge?.participants_count ?? 0;
  const disabled = !challenge || !onOpenChallenge;

  return (
    <Pressable
      onPress={onOpenChallenge}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      accessibilityLabel={challenge ? `This week's challenge: ${challenge.title}. Take action` : 'No active challenge'}
      className="min-h-[64px] flex-row items-center gap-md border-t border-track py-[12px] active:opacity-75"
    >
      <View className={`h-[40px] w-[40px] items-center justify-center rounded-full ${disabled ? 'bg-surface-raised' : 'bg-olive-tint'}`}>
        <Feather name="award" size={19} color={disabled ? colors.textSecondary : colors.lime} />
      </View>
      <View className="flex-1 gap-[2px]">
        <Text numberOfLines={2} className={`font-heading text-[20px] leading-[24px] uppercase ${disabled ? 'text-subtle' : 'text-white'}`}>
          {challenge?.title ?? 'No active challenge'}
        </Text>
        <Text className="font-body text-subtle text-[14px] leading-[19px]">
          This week's challenge · {participantCount} {participantCount === 1 ? 'dad' : 'dads'} taking part
        </Text>
      </View>
      {disabled ? null : <Feather name="chevron-right" size={20} color={colors.textSecondary} />}
    </Pressable>
  );
}

export default memo(ChallengeCard);
