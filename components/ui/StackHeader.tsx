import React from 'react';
import { Text, View } from 'react-native';

import IconButton from './IconButton';

type StackHeaderProps = {
  title: string;
  /** Supporting line under the title (sentence case). */
  subtitle?: string;
  /** Small status beside the back button, e.g. "Apple Health · synced 07:15". */
  meta?: string;
  onBack?: () => void;
  backLabel?: string;
  backDisabled?: boolean;
  /** Optional control pinned top-right (one IconButton). */
  trailing?: React.ReactNode;
};

/** Rings stack-screen header (mockup 02): round back button, meta line, large condensed title. */
export default function StackHeader({
  title,
  subtitle,
  meta,
  onBack,
  backLabel = 'Go back',
  backDisabled = false,
  trailing,
}: StackHeaderProps) {
  return (
    <View className="gap-md">
      <View className="min-h-[48px] flex-row items-center gap-md">
        {onBack ? <IconButton icon="chevron-left" tone="lime" onPress={onBack} accessibilityLabel={backLabel} disabled={backDisabled} /> : null}
        <Text numberOfLines={2} className="flex-1 font-body text-subtle text-[14px] leading-[19px]">
          {meta ?? ''}
        </Text>
        {trailing}
      </View>
      <View className="gap-xs">
        <Text accessibilityRole="header" className="font-heading text-white text-[36px] leading-[38px] uppercase">
          {title}
        </Text>
        {subtitle ? (
          <Text className="font-body text-subtle text-[15px] leading-[21px]">{subtitle}</Text>
        ) : null}
      </View>
    </View>
  );
}
