import React from 'react';
import { Feather } from '@expo/vector-icons';
import { Pressable } from 'react-native';

import { colors } from '../../theme';

type IconButtonProps = {
  icon: keyof typeof Feather.glyphMap;
  onPress?: () => void;
  accessibilityLabel: string;
  accessibilityHint?: string;
  /** lime for navigation (back), white for neutral actions (close, more). */
  tone?: 'lime' | 'white';
  disabled?: boolean;
};

/** Rings round control: 44pt raised circle used for back, close and header actions. */
export default function IconButton({
  icon,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  tone = 'white',
  disabled = false,
}: IconButtonProps) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      hitSlop={6}
      style={{ opacity: disabled ? 0.5 : 1 }}
      className="h-[44px] w-[44px] items-center justify-center rounded-full border border-track bg-surface-raised active:opacity-75"
    >
      <Feather name={icon} size={20} color={tone === 'lime' ? colors.lime : colors.text} />
    </Pressable>
  );
}
