import React, { memo, useEffect, useRef } from 'react';
import { Pressable, Text, View } from 'react-native';

import LimeButton from './LimeButton';
import type { ProMoment } from '../lib/proMoments';
import { trackEvent } from '../lib/analytics';

type ProUpgradeSectionProps = {
  moment: ProMoment;
  source: string;
  feature?: string;
  userId?: string;
  onPress: () => void;
  /** Legacy callers may still supply copy. Only membership navigation is rendered. */
  lead?: string | null;
  /** `sm` keeps the section quiet when it sits inside another section. */
  size?: 'lg' | 'sm';
  className?: string;
};

function ProUpgradeSection({
  source,
  feature = source,
  userId,
  onPress,
  size = 'lg',
  className = '',
}: ProUpgradeSectionProps) {
  const large = size === 'lg';
  const viewed = useRef(false);
  useEffect(() => {
    if (viewed.current) return;
    viewed.current = true;
    trackEvent('lock_viewed', { feature, source }, userId);
  }, [feature, source, userId]);

  return (
    <View className={`gap-md border-b border-border pb-lg ${className}`}>
      {large ? (
        <LimeButton label="View membership" onPress={onPress} />
      ) : (
        <Pressable
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel="View membership"
          className="min-h-[44px] self-start justify-center border-b border-lime active:opacity-70"
        >
          <Text className="font-heading-bold text-lime text-[11px] uppercase">View membership</Text>
        </Pressable>
      )}
    </View>
  );
}

export default memo(ProUpgradeSection);
