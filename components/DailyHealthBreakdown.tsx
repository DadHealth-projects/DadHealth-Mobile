import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import SectionLabel from './ui/SectionLabel';
import Surface from './ui/Surface';
import { isDailyHealthV4, isDailyHealthV5 } from '../lib/scorePresentation';
import type { DailyHealthBreakdown as DailyRow } from '../lib/dailyHealthBreakdown';

type Props = {
  rows: DailyRow[];
  loading: boolean;
  error: string | null;
  isOffline: boolean;
  onImportedWorkoutsPress?: () => void;
};

export function sourceLabel(source: string | null): string {
  switch (source) {
    case 'apple_health':
      return 'Apple Health';
    case 'health_connect':
      return 'Health Connect';
    case 'manual':
      return 'Manually logged';
    default:
      return source ? 'Recorded data' : 'Not recorded';
  }
}

/** Sleep hours as "6h 48m"; missing sleep is labelled "Not recorded". */
export function formatSleepDuration(hours: number | null | undefined): string {
  if (hours == null) return 'Not recorded';
  let whole = Math.floor(hours);
  let minutes = Math.round((hours - whole) * 60);
  if (minutes === 60) { whole += 1; minutes = 0; }
  return `${whole}h ${minutes}m`;
}

function formatValue(
  value: number | null,
  unit = ''
): string {
  if (value === null) return 'Not recorded';

  return Number(value.toFixed(2)).toLocaleString() + unit;
}

export function dayLabel(date: string, short = false): string {
  return new Date(date + 'T00:00:00Z').toLocaleDateString(
    'en-GB',
    {
      weekday: short ? 'short' : 'long',
      day: 'numeric',
      month: short ? undefined : 'short',
      timeZone: 'UTC',
    }
  );
}

function HealthRow({
  label,
  value,
  detail,
  onPress,
}: {
  label: string;
  value: string;
  detail?: string;
  onPress?: () => void;
}) {
  const Row = onPress ? Pressable : View;
  return (
    <Row onPress={onPress} accessibilityRole={onPress ? "button" : undefined} className="min-h-[52px] flex-row items-center justify-between gap-md border-t border-track py-[10px]">
      <View className="flex-1 gap-[2px]">
        <Text className="font-body-semibold text-white text-[15px]">
          {label}
        </Text>
        {detail ? (
          <Text className="font-body text-subtle text-[13px] leading-[18px]">
            {detail}
          </Text>
        ) : null}
      </View>
      <Text selectable className={value === 'Not recorded'
          ? 'max-w-[48%] shrink font-body text-subtle text-[13px] text-right'
          : 'max-w-[48%] shrink font-heading text-white text-[18px] text-right'}>
        {value}
      </Text>
    </Row>
  );
}

/** Daily measurements and point contributions for models that use them. */
export default function DailyHealthBreakdown({
  rows,
  loading,
  error,
  isOffline,
  onImportedWorkoutsPress,
}: Props) {
  const [selectedDate, setSelectedDate] =
    useState<string | null>(null);

  const selected =
    rows.find(row => row.activity_date === selectedDate) ??
    rows[0];

  const showPoints = isDailyHealthV4(selected?.score_model_version)
    || isDailyHealthV5(selected?.score_model_version);

  return (
    <Surface className="gap-md">
      <SectionLabel>Last 7 days</SectionLabel>

      {isOffline ? (
        <Text className="font-body text-subtle text-[13px]">
          {selected
            ? 'Offline - showing previously loaded data.'
            : 'Connect to the internet to view your health data.'}
        </Text>
      ) : null}

      {loading && !selected ? (
        <View className="gap-md" accessibilityLabel="Loading health data">
          <View className="flex-row gap-[6px]">
            {Array.from({ length: 7 }, (_, index) => (
              <View
                key={index}
                className="flex-1 h-[58px] rounded-[14px] bg-surface-raised"
              />
            ))}
          </View>

          <View className="h-[18px] w-[140px] rounded-full bg-surface-raised" />

          {Array.from({ length: 4 }, (_, index) => (
            <View
              key={index}
              className="flex-row items-center justify-between border-t border-track py-md"
            >
              <View className="gap-xs flex-1">
                <View className="h-[14px] w-[45%] rounded-full bg-surface-raised" />
                <View className="h-[10px] w-[30%] rounded-full bg-surface-raised" />
              </View>
              <View className="h-[18px] w-[60px] rounded-full bg-surface-raised" />
            </View>
          ))}
        </View>
      ) : null}


      {selected ? (
        <>
          <View className="w-full flex-row flex-nowrap gap-[6px]">
            {[...rows].reverse().map(row => {
              const active =
                row.activity_date === selected.activity_date;

              const weekday = new Date(
                row.activity_date + 'T00:00:00Z'
              ).toLocaleDateString('en-GB', {
                weekday: 'short',
                timeZone: 'UTC',
              });

              return (
                <Pressable
                  key={row.activity_date}
                  onPress={() => setSelectedDate(row.activity_date)}
                  accessibilityRole="button"
                  accessibilityLabel={dayLabel(row.activity_date)}
                  accessibilityState={{ selected: active }}
                  style={{ borderCurve: 'continuous' }}
                  className={
                    'flex-1 min-w-0 min-h-[58px] items-center justify-center rounded-[14px] py-xs active:opacity-80 ' +
                    (active ? 'bg-lime' : 'bg-surface-raised')
                  }
                >
                  <Text
                    numberOfLines={1}
                    maxFontSizeMultiplier={1.3}
                    className={
                      'font-heading-bold text-center text-[11px] uppercase ' +
                      (active ? 'text-dark' : 'text-subtle')
                    }
                  >
                    {weekday}
                  </Text>
                  <Text maxFontSizeMultiplier={1.3} className={
                    'font-heading text-center text-[18px] ' +
                    (active ? 'text-dark' : 'text-white')
                  }>
                    {Number(row.activity_date.slice(-2))}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View>
            <Text className="font-heading-bold text-lime text-[13px] tracking-[2px] uppercase pb-xs">
              {dayLabel(selected.activity_date)}
            </Text>

            <HealthRow
              label="Steps"
              value={formatValue(selected.steps)}
              detail={sourceLabel(selected.steps_source)}
            />

            <HealthRow
              label="Sleep"
              value={formatValue(selected.sleep_hours, ' hrs')}
              detail={showPoints
                ? `${sourceLabel(selected.sleep_source)} · ${formatValue(selected.sleep_points)} / 2 pts`
                : sourceLabel(selected.sleep_source)}
            />

            <HealthRow
              label="Imported workouts"
              value={formatValue(selected.imported_minutes, ' min')}
              detail={sourceLabel(selected.imported_source)}
              onPress={onImportedWorkoutsPress}
            />

            <HealthRow
              label="Dad Health workouts"
              value={formatValue(selected.workout_minutes, ' min')}
            />

            <HealthRow
              label="Manual exercise"
              value={formatValue(selected.manual_minutes, ' min')}
            />

            <HealthRow
              label="Combined exercise"
              value={formatValue(selected.effective_minutes, ' min')}
              detail={showPoints
                ? `Movement: ${formatValue(selected.movement_points)} / 2 pts`
                : undefined}
            />

            {showPoints ? (
              <HealthRow
                label="Daily activity contribution"
                value={`${formatValue(selected.activity_points)} / 4 pts`}
                detail="Counts towards your rolling 7-day Body score."
              />
            ) : null}

            <Text className="font-body text-subtle text-[13px] leading-[18px] mt-sm">
              Exercise totals use the highest daily duration across
              sources to avoid counting the same workout twice.
            </Text>
          </View>
        </>
      ) : !loading && !error && !isOffline ? (
        <Text className="font-body text-subtle text-[14px]">
          No health data is available yet.
        </Text>
      ) : null}
    </Surface>
  );
}
