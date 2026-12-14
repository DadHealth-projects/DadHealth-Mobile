import React, { memo, useEffect, useMemo, useRef } from 'react';
import { Text, View } from 'react-native';

import { checkInRecommendation, type CheckInAction } from '../../lib/checkInRecommendation';
import ProBadge from './ProBadge';
import { trackEvent } from '../../lib/analytics';
import ListRow from '../ui/ListRow';
import PillButton from '../ui/PillButton';
import SectionLabel from '../ui/SectionLabel';
import Surface from '../ui/Surface';

/**
 * Moment 2 — what a dad sees straight after the daily check-in: one free
 * recommendation drawn from what he just reported, then the Pro line beside it.
 */
function CheckInFollowUp({
  moodValue,
  stressLevel,
  energyLevel,
  connectionLevel,
  planAccess,
  userId,
  onAction,
  onPlan,
}: {
  moodValue: number;
  stressLevel: number | null;
  energyLevel: number | null;
  connectionLevel: number | null;
  planAccess: boolean | null;
  userId?: string;
  onAction: (action: CheckInAction) => void;
  onPlan: () => void;
}) {
  const lockViewed = useRef(false);
  useEffect(() => {
    if (planAccess !== false || lockViewed.current) return;
    lockViewed.current = true;
    trackEvent('lock_viewed', { feature: 'mind_plan', source: 'checkIn' }, userId);
  }, [planAccess, userId]);
  const advice = useMemo(
    () => checkInRecommendation(moodValue, stressLevel, energyLevel, connectionLevel),
    [connectionLevel, energyLevel, moodValue, stressLevel],
  );
  return (
    <Surface className="gap-sm">
      <SectionLabel>Your check-in</SectionLabel>
      <Text className="font-heading text-white text-[24px] leading-[27px] uppercase">
        {advice.primary.state}
      </Text>
      <Text className="font-body text-subtle text-[15px] leading-[21px]">
        {advice.primary.recommendation}
      </Text>
      <View className="pt-sm">
        <PillButton
          variant="secondary"
          label={advice.primary.action.label}
          onPress={() => onAction(advice.primary.action.action)}
        />
      </View>
      <ListRow
        divided
        icon="calendar"
        title="Build my plan"
        detail="A seven-day plan shaped around your goals."
        onPress={onPlan}
        accessibilityLabel={planAccess === false ? 'Build my plan with Dad Health Pro' : 'Build my plan'}
        trailing={planAccess === false ? <ProBadge /> : null}
      />
    </Surface>
  );
}

export default memo(CheckInFollowUp);
