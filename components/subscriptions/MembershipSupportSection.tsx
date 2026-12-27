import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { colors } from '../../theme';

type Props = {
  setup: boolean;
  busy: boolean;
  onDirectory?: () => void;
  onSupport: () => void;
};

export default function renderMembershipSupport({
  setup, busy, onDirectory, onSupport
}: Props) {
  return (
    <View className="gap-sm">
      <Text className="font-heading-bold text-subtle text-[14px] tracking-[2px]">
        SUPPORT
      </Text>

      <View className="rounded-[24px] bg-surface px-[18px]">
        {onDirectory ? (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={onDirectory}
            className="flex-row items-center gap-sm min-h-[64px] py-md border-b border-track active:opacity-70"
            style={{ opacity: busy ? 0.5 : 1 }}
          >
            <Feather name="message-circle" size={22} color={colors.lime} />

            <Text className="flex-1 font-body-semibold text-white text-[17px]">
              Find a Therapist
            </Text>

            <Feather name="chevron-right" size={20} color={colors.textSecondary} />
          </Pressable>
        ) : null}

        <Pressable
          accessibilityRole="button"
          onPress={onSupport}
          className="flex-row items-center gap-sm min-h-[76px] py-md active:opacity-70"
        >
          <Feather name="heart" size={22} color={colors.lime} />

          <View className="flex-1">
            <Text className="font-body-semibold text-white text-[17px]">
              {setup ? 'Free support' : 'Crisis support'}
            </Text>

            <Text className="font-body text-subtle text-[14px]">
              {setup ? 'Crisis support and quick fixes' : 'Get help now'}
            </Text>
          </View>

          <Feather name="chevron-right" size={20} color={colors.textSecondary} />
        </Pressable>
      </View>
    </View>
  );
}
