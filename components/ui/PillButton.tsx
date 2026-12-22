import ButtonLoadingLine from './ButtonLoadingLine';
import React from 'react';
import { Pressable, Text } from 'react-native';


type PillButtonProps = {
  label: string;
  onPress?: () => void;
  /** primary: lime fill (one per view). secondary: raised dark fill. */
  variant?: 'primary' | 'secondary';
  shape?: 'pill' | 'button';
  disabled?: boolean;
  loading?: boolean;
  loadingLabel?: string;
  accessibilityLabel?: string;
};

/** Rings fully rounded button. */
export default function PillButton({
  label,
  onPress,
  variant = 'primary',
  shape = 'pill',
  disabled = false,
  loading = false,
  loadingLabel = 'Please wait…',
  accessibilityLabel,
}: PillButtonProps) {
  const primary = variant === 'primary';
  const inactive = disabled || loading;
  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={loading ? loadingLabel : accessibilityLabel ?? label}
      accessibilityState={{ disabled: inactive, busy: loading }}
      style={({ pressed }) => ({ opacity: inactive && !loading ? 0.55 : pressed ? 0.85 : 1 })}
      className={`min-h-[48px] items-center justify-center px-lg ${shape === 'button' ? 'rounded-button py-md' : 'rounded-full py-[12px]'} ${
        primary ? 'bg-lime' : 'bg-surface-raised'
      }`}
    >
      <Text
          maxFontSizeMultiplier={1.4}
          className={`text-center font-heading-bold text-[15px] uppercase ${shape === 'button' ? 'tracking-[1px]' : 'tracking-[2px]'} ${
            primary ? 'text-dark' : 'text-white'
          }`}
        >
          {loading ? loadingLabel : label}
        </Text>
      {loading ? <ButtonLoadingLine color={primary ? '#101010' : '#FFFFFF'} /> : null}
    </Pressable>
  );
}
