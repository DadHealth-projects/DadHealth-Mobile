import ButtonLoadingLine from '../ui/ButtonLoadingLine';
import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { colors } from '../../theme';

type Props = {
  eyebrow: string;
  title: string;
  description?: string | null;
  icon: 'play' | 'ai' | 'activity' | 'shopping-cart' | 'calculator' | 'sun' | 'coffee' | 'calendar' | 'heart';
  actionLabel?: string;
  onPress?: () => void;
  locked?: boolean;
  loading?: boolean;
  badge?: React.ReactNode;
  children?: React.ReactNode;
};

export default function BodyActionCard({
  eyebrow,
  title,
  description,
  icon,
  actionLabel,
  onPress,
  locked = false,
  loading = false,
  badge,
  children,
}: Props) {
  const iconColor = locked ? colors.textSecondary : colors.dark;

  return (
    <View
      style={{ borderCurve: 'continuous' }}
      className="rounded-[24px] border border-lime/20 bg-surface"
    >
      <Pressable
        onPress={onPress}
        disabled={!onPress || loading}
        accessibilityRole={onPress ? 'button' : undefined}
        accessibilityLabel={onPress ? [eyebrow, title, description, actionLabel].filter(Boolean).join('. ') : undefined}
        accessibilityState={onPress ? { disabled: loading, busy: loading } : undefined}
        className="flex-row items-center gap-[12px] p-[20px] active:opacity-80"
      >
        <View style={{ flex: 1, minWidth: 0 }} className="gap-[5px]">
          <Text className="font-heading-bold text-lime text-[12px] tracking-[1.5px] uppercase">
            {eyebrow}
          </Text>
          <Text className="font-heading-bold text-white text-[24px] leading-[28px] uppercase">
            {title}
          </Text>
          {description ? (
            <Text className="font-body text-subtle text-[14px] leading-[20px]">
              {description}
            </Text>
          ) : null}
          {badge ? <View className="self-start mt-xs">{badge}</View> : null}
        </View>

        {onPress ? (
          <View accessible={false} className={`h-[52px] w-[52px] shrink-0 rounded-full items-center justify-center ${locked ? 'bg-surface-raised border border-track' : 'bg-lime'}`}>
            {loading ? (
              <Text
                style={{
                  color: iconColor,
                  fontSize: 10,
                  lineHeight: 13,
                  textAlign: 'center',
                  fontWeight: '600',
                  paddingHorizontal: 4
                }}
              >
                Wait…
              </Text>
            ) : locked ? (
              <Feather name="lock" size={22} color={iconColor} />
            ) : icon === 'ai' ? (
              <MaterialCommunityIcons name="creation" size={25} color={iconColor} />
            ) : icon === 'calculator' ? (
              <MaterialCommunityIcons name="calculator-variant-outline" size={25} color={iconColor} />
            ) : (
              <Feather name={icon} size={23} color={iconColor} />
            )}
          {loading ? <ButtonLoadingLine color={iconColor} compact /> : null}
          </View>
        ) : null}
      </Pressable>
      {children ? <View className="px-[20px]">{children}</View> : null}
    </View>
  );
}
