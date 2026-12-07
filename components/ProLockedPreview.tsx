import React, { useEffect, useRef } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';

import { colors } from '../theme';
import ProBadge from './dashboard/ProBadge';
import type { ProMoment } from '../lib/proMoments';
import { trackEvent } from '../lib/analytics';

type ProLockedPreviewProps = {
  lock: ProMoment;
  source: string;
  feature?: string;
  userId?: string;
  onPress: () => void;
  /** Feature preview without restricted values or personal Pro content. */
  children: React.ReactNode;
  className?: string;
};

/**
 * A Pro feature shown as a visible preview behind a lock — the presentation rule is
 * "never block a feature without showing a preview of what is behind the lock".
 *
 * A non-sensitive feature preview renders at reduced opacity and is not
 * interactive; the label, copy and action sit below it in the usual flat
 * section composition.
 */
export default function ProLockedPreview({
  lock,
  source,
  feature = source,
  userId,
  onPress,
  children,
  className = '',
}: ProLockedPreviewProps) {
  const viewed = useRef(false);
  useEffect(() => {
    if (viewed.current) return;
    viewed.current = true;
    trackEvent('lock_viewed', { feature, source }, userId);
  }, [feature, source, userId]);
  return (
    <View className={`gap-md border-b border-border pb-lg ${className}`}>
      <View>
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{ opacity: 0.28 }}
        >
          {children}
        </View>

        <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
          <View className="h-[42px] w-[42px] rounded-full bg-dark/80 border border-lime/40 items-center justify-center">
            <Feather name="lock" size={17} color={colors.lime} />
          </View>
        </View>
      </View>

      <View>
        <View className="flex-row items-center justify-between gap-sm">
          <Text className="flex-1 font-heading-bold text-lime text-[11px] tracking-label uppercase">
            {lock.eyebrow}
          </Text>
          <ProBadge />
        </View>
        <Text className="font-heading-bold text-white text-[17px] uppercase mt-xs">
          {lock.heading}
        </Text>
        <Text className="font-body text-muted-text text-[14px] leading-[18px] mt-xs">
          {lock.body}
        </Text>
      </View>

      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={lock.cta}
        className="min-h-[44px] self-start justify-center border-b border-lime active:opacity-70"
      >
        <Text className="font-heading-bold text-lime text-[11px] uppercase">{lock.cta}</Text>
      </Pressable>
    </View>
  );
}
