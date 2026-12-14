import React from 'react';
import { Platform, Switch, Text, View } from 'react-native';

import { colors } from '../../theme';

type SwitchRowProps = {
  title: string;
  detail?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  /** Hairline above the row when it follows another row in a group. */
  divided?: boolean;
};

/** Rings settings toggle row using the native Switch (lime when on). */
export default function SwitchRow({
  title,
  detail,
  value,
  onValueChange,
  disabled = false,
  accessibilityLabel,
  divided = false,
}: SwitchRowProps) {
  return (
    <View className={`min-h-[64px] flex-row items-center gap-md py-[12px] ${divided ? 'border-t border-track' : ''}`}>
      <View className="flex-1 gap-[2px]">
        <Text className={`font-heading text-[20px] leading-[24px] uppercase ${disabled ? 'text-subtle' : 'text-white'}`}>{title}</Text>
        {detail ? <Text className="font-body text-subtle text-[14px] leading-[19px]">{detail}</Text> : null}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        accessibilityLabel={accessibilityLabel ?? title}
        trackColor={{ false: colors.track, true: colors.lime }}
        ios_backgroundColor={colors.track}
        thumbColor={Platform.OS === 'android' ? (value ? colors.dark : colors.textSecondary) : undefined}
      />
    </View>
  );
}
