import ButtonLoadingLine from './ui/ButtonLoadingLine';
import React from 'react';
import { Pressable, Text } from 'react-native';

import { shadows } from '../theme';

type LimeButtonProps = {
  label: string;
  onPress?: () => void;
  disabled?: boolean;
  loading?: boolean;
  loadingLabel?: string;
  accessibilityLabel?: string;
};

export default function LimeButton({
  label,
  onPress,
  disabled = false,
  loading = false,
  loadingLabel = 'Please wait…',
  accessibilityLabel,
}: LimeButtonProps) {
  const isDisabled = disabled || loading;

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityState={{
        disabled: isDisabled,
        busy: loading,
      }}
      accessibilityLabel={loading ? loadingLabel : accessibilityLabel ?? label}
      style={({ pressed }) => [
        shadows.button,
        {
          opacity: isDisabled && !loading ? 0.55 : pressed ? 0.9 : 1,
        },
      ]}
      className="min-h-[48px] bg-lime rounded-button px-lg py-md items-center justify-center"
    >
      <Text className="text-center font-heading-bold text-dark text-[15px] tracking-[1px] uppercase">
          {loading ? loadingLabel : label}
        </Text>
      {loading ? <ButtonLoadingLine color="#101010" /> : null}
    </Pressable>
  );
}
