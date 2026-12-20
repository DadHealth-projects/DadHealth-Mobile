import React, { useEffect, useRef } from 'react';
import type { ImageSourcePropType } from 'react-native';

import BodyActionCard from './BodyActionCard';
import ProBadge from '../dashboard/ProBadge';
import { trackEvent } from '../../lib/analytics';

type BodyProLockedCardProps = {
  eyebrow: string;
  title: string;
  description: string;
  icon?: React.ComponentProps<typeof BodyActionCard>['icon'];
  preview?: ImageSourcePropType;
  previewLabel?: string;
  buttonLabel: string;
  source: string;
  feature?: string;
  userId?: string;
  trackLockView?: boolean;
  onUnlock: () => void;
};

export default function BodyProLockedCard({
  icon,
  eyebrow,
  title,
  description,
  buttonLabel,
  source,
  feature = source,
  userId,
  trackLockView = true,
  onUnlock,
}: BodyProLockedCardProps) {
  const viewed = useRef(false);
  useEffect(() => {
    if (!trackLockView || viewed.current) return;
    viewed.current = true;
    trackEvent('lock_viewed', { feature, source }, userId);
  }, [feature, source, trackLockView, userId]);
  return (
    <BodyActionCard
      eyebrow={eyebrow}
      title={title}
      description={description}
      icon={icon ?? (feature === 'ai_workout' ? 'ai' : 'shopping-cart')}
      locked
      badge={<ProBadge />}
      actionLabel={buttonLabel.replace(' →', '')}
      onPress={onUnlock}
    />
  );
}
