import React, { memo } from 'react';
import { Text, View } from 'react-native';

import PillButton from '../ui/PillButton';
import SectionLabel from '../ui/SectionLabel';
import Surface from '../ui/Surface';

type TodayFocusCardProps = {
  /** Pillar named in the eyebrow ("Your one focus: Bond"). */
  pillar: string;
  title: string;
  description: string;
  actionLabel: string;
  onPress: () => void;
};

/** The single recommended action on Today; the only lime primary button on the screen. */
function TodayFocusCard({ pillar, title, description, actionLabel, onPress }: TodayFocusCardProps) {
  return (
    <Surface variant="focus" className="gap-sm">
      <SectionLabel>Your one focus: {pillar}</SectionLabel>
      <Text className="font-heading text-white text-[28px] leading-[31px] uppercase">
        {title}
      </Text>
      <Text className="font-body text-subtle text-[15px] leading-[21px]">
        {description}
      </Text>
      <View className="pt-sm">
        <PillButton label={actionLabel} onPress={onPress} />
      </View>
    </Surface>
  );
}

export default memo(TodayFocusCard);
