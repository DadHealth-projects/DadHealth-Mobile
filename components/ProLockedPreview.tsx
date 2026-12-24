import React, { useEffect, useRef } from 'react';
import LimeButton from './LimeButton';
import { trackEvent } from '../lib/analytics';

type ProLockedPreviewProps = {
  source: string;
  feature?: string;
  userId?: string;
  onPress: () => void;
};

export default function ProLockedPreview({
  source,
  feature = source,
  userId,
  onPress,
}: ProLockedPreviewProps) {
  const viewed = useRef(false);
  useEffect(() => {
    if (viewed.current) return;
    viewed.current = true;
    trackEvent('lock_viewed', { feature, source }, userId);
  }, [feature, source, userId]);
  return <LimeButton label="View membership" onPress={onPress} />;
}
