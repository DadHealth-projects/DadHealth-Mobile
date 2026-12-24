
import React, { useEffect, useRef } from 'react';

import LimeButton from '../LimeButton';
import { trackEvent } from '../../lib/analytics';

type MindPlanLockedCardProps = {
  rings?: boolean;
  onUnlock: () => void;
  userId?: string;
};

export default function MindPlanLockedCard({
  onUnlock,
  userId,
}: MindPlanLockedCardProps) {
  const viewed = useRef(false);
  useEffect(() => {
    if (viewed.current) return;
    viewed.current = true;
    trackEvent('lock_viewed', { feature: 'mind_plan', source: 'mind_plan' }, userId);
  }, [userId]);
  return <LimeButton label="View membership" onPress={onUnlock} />;
}
