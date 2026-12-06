import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { isDailyHealthV4 } from '../lib/scorePresentation';
import type { DailyHealthBreakdown as DailyRow } from '../lib/dailyHealthBreakdown';

type Props = {
  rows: DailyRow[];
  loading: boolean;
  error: string | null;
  isOffline: boolean;
  onRetry: () => void;
};

function sourceLabel(source: string | null): string {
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

function formatValue(
  value: number | null,
  unit = ''
): string {
  if (value === null) return 'Not recorded';

  return Number(value.toFixed(2)).toLocaleString() + unit;
}

function dayLabel(date: string, short = false): string {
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
}: {
  label: string;
  value: string;
  detail?: string;
}) {
  return (
    <View className="flex-row items-center justify-between gap-md border-b border-border py-sm">
      <View className="flex-1 gap-xs">
        <Text className="font-body-semibold text-white text-[14px]">
          {label}
        </Text>
        {detail ? (
          <Text className="font-body text-muted-text text-[12px]">
            {detail}
          </Text>
        ) : null}
      </View>
      <Text className="max-w-[48%] shrink font-heading-semibold text-white text-[16px] text-right">
        {value}
      </Text>
    </View>
  );
}

export default function DailyHealthBreakdown({
  rows,
  loading,
  error,
  isOffline,
  onRetry,
}: Props) {
  const [selectedDate, setSelectedDate] =
    useState<string | null>(null);

  const selected =
    rows.find(row => row.activity_date === selectedDate) ??
    rows[0];

  const showPoints = isDailyHealthV4(
    selected?.score_model_version
  );

  return (
    <View className="gap-md border-b border-border pb-lg">
      <Text className="font-heading-bold text-white text-[20px] uppercase">
        Last 7 days
      </Text>

      {isOffline ? (
        <Text className="font-body text-muted-text text-[12px]">
          {selected
            ? 'Offline - showing previously loaded data.'
            : 'Connect to the internet to view your health data.'}
        </Text>
      ) : null}

      {loading && !selected ? (
        <View className="gap-md" accessibilityLabel="Loading health data">
          <View className="flex-row gap-[4px]">
            {Array.from({ length: 7 }, (_, index) => (
              <View
                key={index}
                className="flex-1 h-[58px] rounded-button bg-white/5"
              />
            ))}
          </View>

          <View className="h-[20px] w-[120px] rounded bg-white/5" />

          {Array.from({ length: 6 }, (_, index) => (
            <View
              key={index}
              className="flex-row items-center justify-between border-b border-border py-md"
            >
              <View className="gap-xs flex-1">
                <View className="h-[14px] w-[45%] rounded bg-white/5" />
                <View className="h-[10px] w-[30%] rounded bg-white/5" />
              </View>
              <View className="h-[18px] w-[60px] rounded bg-white/5" />
            </View>
          ))}
        </View>
      ) : null}

      {error && !isOffline ? (
        <View className="gap-xs">
          <Text className="font-body text-muted-text text-[13px]">
            {error}
          </Text>
          <Pressable
            onPress={onRetry}
            disabled={loading}
            accessibilityRole="button"
            accessibilityState={{ disabled: loading }}
            className="self-start min-h-[48px] justify-center"
          >
            <Text className="font-body-semibold text-lime text-[14px]">
              Try again
            </Text>
          </Pressable>
        </View>
      ) : null}

      {selected ? (
        <>
          <View className="w-full flex-row flex-nowrap justify-center gap-[4px]">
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
                  className={
                    'flex-1 min-w-0 min-h-[58px] items-center justify-center rounded-button border py-xs ' +
                    (active
                      ? 'border-lime bg-lime'
                      : 'border-border')
                  }
                >
                  <Text
                    numberOfLines={1}
                    className={
                      'font-heading-semibold text-center text-[11px] ' +
                      (active ? 'text-dark' : 'text-white')
                    }
                  >
                    {weekday}
                  </Text>
                  <Text className={
                    'font-heading-bold text-center text-[18px] ' +
                    (active ? 'text-dark' : 'text-white')
                  }>
                    {Number(row.activity_date.slice(-2))}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View className="gap-xs">
            <Text className="font-heading-bold text-lime text-[16px] uppercase">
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

            <Text className="font-body text-muted-text text-[12px] leading-[18px] mt-xs">
              Exercise totals use the highest daily duration across
              sources to avoid counting the same workout twice.
            </Text>
          </View>
        </>
      ) : !loading && !error && !isOffline ? (
        <Text className="font-body text-muted-text text-[14px]">
          No health data is available yet.
        </Text>
      ) : null}
    </View>
  );
}
