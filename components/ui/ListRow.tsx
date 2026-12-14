import React from 'react';
import { Feather } from '@expo/vector-icons';
import { Pressable, Text, View } from 'react-native';

import { colors } from '../../theme';

type ListRowProps = {
  icon: keyof typeof Feather.glyphMap;
  title: string;
  detail?: string;
  onPress?: () => void;
  disabled?: boolean;
  /** Locked rows dim the title and show a lock instead of a chevron. */
  locked?: boolean;
  /** destructive: red icon and title, no chevron (sign out, delete). */
  tone?: 'default' | 'destructive';
  /** Short trailing status text shown before the chevron (e.g. "On", "Pro"). */
  value?: string;
  /** Replaces the default trailing chevron/lock (e.g. ProBadge). */
  trailing?: React.ReactNode;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** Draws a hairline above the row when it follows another row in a group. */
  divided?: boolean;
};

/** Rings list row: icon well, condensed title, subtle detail, trailing affordance. */
export default function ListRow({
  icon,
  title,
  detail,
  onPress,
  disabled = false,
  locked = false,
  tone = 'default',
  value,
  trailing,
  accessibilityLabel,
  accessibilityHint,
  divided = false,
}: ListRowProps) {
  const inactive = disabled || !onPress;
  const destructive = tone === 'destructive';
  const iconColour = destructive ? colors.danger : locked || disabled ? colors.textSecondary : colors.lime;
  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (detail ? `${title}. ${detail}` : title)}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive }}
      className={`min-h-[64px] flex-row items-center gap-md py-[12px] active:opacity-75 ${divided ? 'border-t border-track' : ''}`}
    >
      <View className={`h-[40px] w-[40px] items-center justify-center rounded-full ${destructive ? 'bg-danger-tint' : locked || disabled ? 'bg-surface-raised' : 'bg-olive-tint'}`}>
        <Feather name={icon} size={19} color={iconColour} />
      </View>
      <View className="flex-1 gap-[2px]">
        <Text
          className={`font-heading text-[20px] leading-[24px] uppercase ${destructive ? 'text-danger' : locked || disabled ? 'text-subtle' : 'text-white'}`}
        >
          {title}
        </Text>
        {detail ? (
          <Text className="font-body text-subtle text-[14px] leading-[19px]">{detail}</Text>
        ) : null}
      </View>
      {value ? <Text className="font-body-semibold text-subtle text-[14px]">{value}</Text> : null}
      {trailing ?? (locked ? (
        <Feather name="lock" size={18} color={colors.textSecondary} />
      ) : onPress && !disabled && !destructive ? (
        <Feather name="chevron-right" size={20} color={colors.textSecondary} />
      ) : null)}
    </Pressable>
  );
}
