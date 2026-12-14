import React from 'react';
import { Feather } from '@expo/vector-icons';
import { Pressable, Text, View } from 'react-native';

import { colors } from '../../theme';

type NoticeProps = {
  /** info: neutral/empty/offline; error: failed read or write that needs attention. */
  tone?: 'info' | 'error';
  icon?: keyof typeof Feather.glyphMap;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  actionDisabled?: boolean;
};

/** Inline Rings status line for empty, offline and failed states; keeps surrounding content in place. */
export default function Notice({ tone = 'info', icon, message, actionLabel, onAction, actionDisabled = false }: NoticeProps) {
  const error = tone === 'error';
  return (
    <View
      accessibilityLiveRegion={error ? 'polite' : undefined}
      style={{ borderCurve: 'continuous' }}
      className="flex-row items-center gap-sm py-[4px]"
    >
      <Feather name={icon ?? (error ? 'alert-circle' : 'info')} size={18} color={error ? colors.danger : colors.textSecondary} />
      <Text selectable className={`flex-1 font-body text-[14px] leading-[20px] ${error ? 'text-danger' : 'text-subtle'}`}>{message}</Text>
      {actionLabel && onAction ? (
        <Pressable
          onPress={onAction}
          disabled={actionDisabled}
          accessibilityRole="button"
          accessibilityState={{ disabled: actionDisabled }}
          className="min-h-[44px] justify-center px-xs active:opacity-70"
        >
          <Text className="font-heading-bold text-lime text-[13px] tracking-[1.5px] uppercase">{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
