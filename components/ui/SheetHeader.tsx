import React from 'react';
import { Text, View } from 'react-native';

import IconButton from './IconButton';

type SheetHeaderProps = {
  title: string;
  subtitle?: string;
  onClose: () => void;
  closeLabel?: string;
  closeDisabled?: boolean;
};

/** Rings sheet/modal header (mockup 03): large condensed title, subtitle, round close button. */
export default function SheetHeader({ title, subtitle, onClose, closeLabel = 'Close', closeDisabled = false }: SheetHeaderProps) {
  return (
    <View className="flex-row items-start gap-md">
      <View className="flex-1 gap-[2px]">
        <Text accessibilityRole="header" className="font-heading text-white text-[32px] leading-[35px] uppercase">
          {title}
        </Text>
        {subtitle ? <Text className="font-body text-subtle text-[15px] leading-[21px]">{subtitle}</Text> : null}
      </View>
      <IconButton icon="x" onPress={onClose} accessibilityLabel={closeLabel} disabled={closeDisabled} />
    </View>
  );
}
