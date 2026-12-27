import MessageModal from '../ui/MessageModal';
import React, { memo } from 'react';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';

import Surface from '../ui/Surface';
import SectionLabel from '../ui/SectionLabel';
import { formatSleepDuration, sourceLabel } from '../DailyHealthBreakdown';
import type { DailyHealthBreakdown } from '../../lib/dailyHealthBreakdown';
import { colors } from '../../theme';

type HealthSnapshotCardProps = {
  rows: DailyHealthBreakdown[];
  /** Account-local date from the dashboard calendar; no row is shown until it is known. */
  todayDate: string | null | undefined;
  error: string | null;
  feedbackDeferred?: boolean;
  onSeeAll: () => void;
};

const NATIVE_SOURCES = ['apple_health', 'health_connect'];

/** Today's synced health metrics (mockup 01), labelled with the source that actually supplied them. */
function HealthSnapshotCard({ rows, todayDate, error, feedbackDeferred, onSeeAll }: HealthSnapshotCardProps) {
  const { fontScale } = useWindowDimensions();
  const row = todayDate ? rows.find((entry) => entry.activity_date === todayDate) ?? null : null;
  const nativeSource = [row?.sleep_source, row?.steps_source, row?.imported_source]
    .find((source) => source && NATIVE_SOURCES.includes(source));
  const title = nativeSource ? `From ${sourceLabel(nativeSource)}` : "Today's activity";
  const metrics = [
    { key: 'sleep', label: 'Sleep', value: formatSleepDuration(row?.sleep_hours), icon: <Feather name="moon" size={20} color={colors.lime} /> },
    { key: 'steps', label: 'Steps', value: row?.steps == null ? 'Not recorded' : row.steps.toLocaleString(), icon: <MaterialCommunityIcons name="shoe-print" size={20} color={colors.lime} /> },
    { key: 'exercise', label: 'Exercise', value: row?.effective_minutes == null ? 'Not recorded' : `${row.effective_minutes} min`, icon: <Feather name="activity" size={20} color={colors.lime} /> },
  ];

  return (
    <Surface className="gap-md">
      <View className="flex-row items-center justify-between gap-sm">
        <View className="flex-1"><SectionLabel>{title}</SectionLabel></View>
        <Pressable
          onPress={onSeeAll}
          accessibilityRole="button"
          accessibilityLabel="See all health data"
          hitSlop={8}
          className="min-h-[44px] flex-row items-center gap-[2px] active:opacity-70"
        >
          <Text className="font-body text-subtle text-[14px]">See all</Text>
          <Feather name="chevron-right" size={16} color={colors.textSecondary} />
        </Pressable>
      </View>
      <View className="flex-row flex-wrap gap-y-md">
        {metrics.map((metric) => (
          <View
            key={metric.key}
            accessible
            accessibilityLabel={`${metric.label} ${metric.value === 'Not recorded' ? 'not recorded' : metric.value}`}
            style={{ width: fontScale > 1.3 ? '50%' : '33.33%' }}
            className="gap-[4px] pr-sm"
          >
            {metric.icon}
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} className={metric.value === 'Not recorded'
                  ? 'font-body text-subtle text-[13px] leading-[30px]'
                  : 'font-heading text-white text-[26px] leading-[30px]'}>
              {metric.value}
            </Text>
            <Text numberOfLines={1} className="font-heading-bold text-subtle text-[12px] tracking-[2px] uppercase">
              {metric.label}
            </Text>
          </View>
        ))}
      </View>
      {error && row ? <MessageModal title="Health data" deferred={feedbackDeferred} message={error} /> : error ? (
        <Text accessibilityLiveRegion="polite" className="font-body text-subtle text-[13px] leading-[18px]">{error}</Text>
      ) : null}
    </Surface>
  );
}

export default memo(HealthSnapshotCard);
