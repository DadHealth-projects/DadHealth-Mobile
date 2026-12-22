
import React, { useEffect, useRef } from 'react';

import ProFeatureLockedCard from '../ProFeatureLockedCard';
import { trackEvent } from '../../lib/analytics';

type MindPlanLockedCardProps = {
  rings?: boolean;
  onUnlock: () => void;
  userId?: string;
};

export default function MindPlanLockedCard({
  rings = false,
  onUnlock,
  userId,
}: MindPlanLockedCardProps) {
  const viewed = useRef(false);
  useEffect(() => {
    if (viewed.current) return;
    viewed.current = true;
    trackEvent('lock_viewed', { feature: 'mind_plan', source: 'mind_plan' }, userId);
  }, [userId]);
  return (
    <ProFeatureLockedCard
      rings={rings}
      eyebrow="Personalised"
      title="Personalised Mind Plan"
      description="A seven-day plan shaped around your goals."
      preview={require('../../assets/mind-plan-blurred-preview.png')}
      previewLabel="Locked preview of your personalised Mind Plan"
      buttonLabel="Unlock my plan →"
      onUnlock={onUnlock}
    />
  );
}
