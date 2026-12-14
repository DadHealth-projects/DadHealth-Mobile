import React, { memo } from 'react';
import { Pressable } from 'react-native';
import { Feather } from '@expo/vector-icons';

import { colors } from '../theme';

type AppMenuButtonProps = {
  onPress: () => void;
  /** Rings header: raised circle matching the avatar. */
  variant?: 'default' | 'rings';
};

function AppMenuButton({ onPress, variant = 'default' }: AppMenuButtonProps) {
  const rings = variant === 'rings';
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Open dashboard sections"
      accessibilityHint="Opens the Dashboard subsection menu"
      hitSlop={10}
      className={rings
        ? 'h-[44px] w-[44px] rounded-full border border-track bg-surface-raised items-center justify-center active:opacity-80'
        : 'h-[44px] w-[44px] rounded-button border border-lime/30 bg-lime/10 items-center justify-center active:opacity-80'}
    >
      <Feather name={rings ? 'menu' : 'chevron-right'} size={rings ? 20 : 24} color={rings ? colors.text : colors.lime} />
    </Pressable>
  );
}

export default memo(AppMenuButton);
