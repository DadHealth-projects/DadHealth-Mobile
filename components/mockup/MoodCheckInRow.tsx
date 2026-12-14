import React, { memo } from 'react';
import { Pressable, Text, View } from 'react-native';

export const MOOD_OPTIONS = [
  { key: 'very-low', emoji: '😣', label: 'Struggling', value: 1 },
  { key: 'low', emoji: '🙁', label: 'Low', value: 2 },
  { key: 'okay', emoji: '😐', label: 'Okay', value: 3 },
  { key: 'good', emoji: '🙂', label: 'Good', value: 4 },
  { key: 'great', emoji: '😄', label: 'Great', value: 5 },
] as const;

export type MoodKey = (typeof MOOD_OPTIONS)[number]['key'];

type MoodCheckInRowProps = {
  selectedKey: MoodKey;
  onSelect: (key: MoodKey, value: number) => void;
  disabled?: boolean;
  lowestLabel?: string;
};

/** Rings check-in chips (mockup 04): raised pills, lime when selected. */
function MoodCheckInRow({
  selectedKey,
  onSelect,
  disabled = false,
  lowestLabel,
}: MoodCheckInRowProps) {
  return (
    <View className="flex-row gap-[6px]">
      {MOOD_OPTIONS.map((option) => {
        const selected = option.key === selectedKey;
        const label = option.key === 'very-low' ? lowestLabel ?? option.label : option.label;

        return (
          <Pressable
            key={option.key}
            disabled={disabled}
            onPress={() => onSelect(option.key, option.value)}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected, disabled }}
            accessibilityLabel={label}
            className={`min-h-[44px] flex-1 items-center justify-center rounded-full px-[4px] ${
              selected ? 'bg-lime' : 'bg-surface-raised'
            }`}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
              maxFontSizeMultiplier={1.3}
              className={`text-center font-body-semibold text-[14px] ${selected ? 'text-dark' : 'text-subtle'}`}
            >
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export default memo(MoodCheckInRow);
