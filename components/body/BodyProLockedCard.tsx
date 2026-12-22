import React, { useEffect, useRef } from 'react';
import type { ImageSourcePropType } from 'react-native';

import type { PreviewKind } from '../ProFeatureIllustration';
import type BodyActionCard from './BodyActionCard';
import ProFeatureLockedCard from '../ProFeatureLockedCard';
import { trackEvent } from '../../lib/analytics';

type BodyProLockedCardProps = {
  eyebrow: string;
  title: string;
  description: string;
  icon?: React.ComponentProps<typeof BodyActionCard>['icon'];
  preview?: ImageSourcePropType;
  previewKind?: PreviewKind;
  previewLabel?: string;
  buttonLabel: string;
  source: string;
  feature?: string;
  userId?: string;
  trackLockView?: boolean;
  onUnlock: () => void;
};

export default function BodyProLockedCard({
  eyebrow,
  title,
  description,
  preview,
  previewKind,
  previewLabel,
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
    <ProFeatureLockedCard
      eyebrow={eyebrow}
      title={title}
      description={description}
      preview={preview}
      previewKind={previewKind}
      previewLabel={previewLabel}
      buttonLabel={buttonLabel}
      onUnlock={onUnlock}
    />
  );
}
