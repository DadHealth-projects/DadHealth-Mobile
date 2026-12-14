import React, { memo, useEffect, useRef } from 'react';
import { Feather } from '@expo/vector-icons';
import { Text, View } from 'react-native';

import { colors } from '../../theme';
import ProBadge from './ProBadge';
import ListRow from '../ui/ListRow';
import Surface from '../ui/Surface';
import { trackEvent } from '../../lib/analytics';
import { calmResetMessage, protectedDatesText, streakDateLabel } from '../../lib/streakPresentation';

/**
 * The streak is the primary habit mechanic.
 *
 * Streak protection is a Pro benefit (checklist item 18): a Pro member's streak
 * survives one missed day. Free members see what that would give them rather
 * than a locked feature.
 */
function StreakCard({
  status, error, onRetry, freezeAccess = null, onUpgrade, userId,
}: {
  status: import('../../hooks/useStreakStatus').LiveStreakStatus | null;
  error: string | null;
  onRetry: () => void;
  freezeAccess?: boolean | null;
  onUpgrade?: () => void;
  userId?: string;
}) {
  const count = status?.state === 'current' ? status.count : null;
  const resetMessage = status?.state === 'current' && !error ? calmResetMessage(status.resetOn, status.calendarDays) : null;
  const lockViewed = useRef(false);
  useEffect(() => {
    if (freezeAccess !== false || lockViewed.current) return;
    lockViewed.current = true;
    trackEvent('lock_viewed', { feature: 'streak_freeze', source: 'streak_freeze' }, userId);
  }, [freezeAccess, userId]);

  return (
    <Surface className="gap-md">
      <View className="flex-row items-center gap-md">
        <View className="h-[44px] w-[44px] rounded-full bg-olive-tint items-center justify-center">
          <Feather name="zap" size={21} color={colors.lime} />
        </View>
        <View className="flex-1">
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.85}
            className="font-heading text-white text-[24px] leading-[27px] uppercase"
          >
            {count !== null
              ? count > 0 ? `${count}-day streak` : 'Start your streak'
              : 'Your check-in streak'}
          </Text>
          <Text className="font-body text-subtle text-[14px] leading-[20px] mt-[2px]">
            {count === null || count > 0
              ? 'Keep showing up, one check-in at a time.'
              : "Complete today's check-in to begin."}
          </Text>
        </View>
      </View>

      {resetMessage ? <Text className="font-body text-subtle text-[14px] leading-[20px]">{resetMessage}</Text> : null}

      {status ? <View className="gap-sm">
        <View className="flex-row gap-[6px]">
          {status.calendarDays.map(date => {
            const protectedDay = status.state === 'current' && status.protectedDates.includes(date);
            return <View key={date} className={`flex-1 items-center gap-[2px] rounded-[12px] py-sm ${protectedDay ? 'bg-olive-tint' : 'bg-surface-raised'}`} accessibilityLabel={`${streakDateLabel(date)}${protectedDay ? ', streak protected' : ''}`}>
              <Text maxFontSizeMultiplier={1.3} className="font-heading-bold text-subtle text-[11px] uppercase">{new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })}</Text>
              <Text maxFontSizeMultiplier={1.3} className="font-heading text-white text-[16px]">{Number(date.slice(-2))}</Text>
              {protectedDay ? <Text className="text-[#9DDFFF] text-[11px]">❄</Text> : null}
            </View>;
          })}
        </View>
        {status.protectedDates.length ? <Text className="font-body text-[#9DDFFF] text-[12px]">
          {status.state === 'current' && !error ? 'Streak protected' : 'Previously recorded protection'} · {protectedDatesText(status.protectedDates)}
        </Text> : null}
      </View> : null}
      {(freezeAccess === true || status?.allowance === 1) && status?.state === 'current' && !error && status.allowance !== null ? (
        <Text className="font-heading-bold text-lime text-[12px] tracking-[2px] uppercase">
          {status.allowance === 1 ? 'One automatic freeze available this week' : status.protectedDates.length ? 'Freeze used · Resets Monday' : 'No freeze available this week'}
        </Text>
      ) : freezeAccess === false && onUpgrade ? (
        <ListRow
          divided
          locked
          icon="shield"
          title="Freeze your streak once a week"
          onPress={onUpgrade}
          accessibilityLabel="Freeze your streak once a week with Dad Health Pro"
          trailing={<ProBadge />}
        />
      ) : null}
    </Surface>
  );
}

export default memo(StreakCard);
