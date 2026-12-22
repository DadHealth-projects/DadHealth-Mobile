import React from 'react';
import { Pressable, Text, View } from 'react-native';
import Svg, { Circle, Line, Polyline, Text as SvgText } from 'react-native-svg';
import BodyProLockedCard from './BodyProLockedCard';
import ProBadge from '../dashboard/ProBadge';
import SectionHeader from '../dashboard/SectionHeader';
import SkeletonBlock from '../skeleton/SkeletonBlock';
import Surface from '../ui/Surface';
import { useWeightSummary } from '../../hooks/useWeightSummary';
import { checkInDate, type CheckInCalendar } from '../../lib/checkInCalendar';
import { shiftDateKey } from '../../lib/manualActivities';
import { WEIGHT_TREND_LIMIT } from '../../lib/weightLogs';
import { formatWeight } from '../../lib/weightUnits';

type Props = {
  userId: string;
  access: boolean;
  calendar?: CheckInCalendar | null;
  refreshing: boolean;
  onUnlock: () => void;
};

export default function WeightTrendCard({ access, userId, calendar, refreshing, onUnlock }: Props) {
  if (!access) return (
    <BodyProLockedCard eyebrow="Weight Trend" title="Track your weight over time"
      description="See how your weight changes over time with your recorded measurements."
      previewKind="weight" previewLabel="Illustrative weight trend chart"
      buttonLabel="Unlock weight trends" source="progressTrends"
      feature="trends" userId={userId} onUnlock={onUnlock} />
  );

  const today = checkInDate(calendar);
  return (
    <Surface className="gap-md">
      <View className="gap-xs">
        <View className="flex-row items-center justify-between gap-sm">
          <SectionHeader title="Weight Trend" className="flex-shrink" />
          <ProBadge />
        </View>
        <Text className="font-body text-subtle">Last 30 days</Text>
      </View>
      {today && calendar ? (
        <Measurements userId={userId} calendar={calendar} today={today} refreshing={refreshing} />
      ) : <Text className="font-body text-subtle">Weight history unavailable. Pull down to refresh.</Text>}
    </Surface>
  );
}

// Mount only with verified access. Unmounting drops the account's history and subscription.
function Measurements({ userId, calendar, today, refreshing }: {
  userId: string; calendar: CheckInCalendar; today: string; refreshing: boolean;
}) {
  const start = shiftDateKey(today, -29);
  // Include the UTC day before local midnight, then apply the account's dated timezone.
  const since = shiftDateKey(start, -1) + 'T00:00:00Z';
  const { rows, unit, stale } = useWeightSummary(userId, since, refreshing);
  const [selectedId, select] = React.useState<string | null>(null);
  if (!rows || !unit) return stale
    ? <Text className="font-body text-subtle">Weight history unavailable. Pull down to refresh when connected.</Text>
    : <SkeletonBlock height={72} radius={12} />;

  const points = rows.flatMap(row => {
    const day = checkInDate(calendar, new Date(row.logged_at));
    return day && day >= start && day <= today && row.user_id === userId
      && Number.isFinite(row.weight_kg) && row.weight_kg > 0
      ? [{ day, kg: row.weight_kg, id: row.id, time: Date.parse(row.logged_at) }] : [];
  });
  const shown = points
    .filter(point => Number.isFinite(point.time))
    .slice(0, WEIGHT_TREND_LIMIT)
    .reverse()
    .sort((a, b) => a.time - b.time);
  const factor = unit === 'kg' ? 1 : 1 / 0.45359237;
  const values = shown.map(point => point.kg * factor);
  const dateLabel = (day: string) => new Date(day + 'T00:00:00Z')
    .toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const low = values.length ? Math.min(...values) : 0;
  const high = values.length ? Math.max(...values) : 0;
  const minimumStep = unit === 'kg' ? 2 : 5;
  const rawStep = Math.max(minimumStep, (high - low) / 3);
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = ([1, 2, 5, 10].find(n => n * magnitude >= rawStep) ?? 10)
    * magnitude;
  const axisMin = Math.max(0, Math.floor(low / step) * step - step);
  const axisMax = Math.max(axisMin + step * 3,
    Math.ceil(high / step) * step + step);
  const ticks = Array.from(
    { length: Math.round((axisMax - axisMin) / step) + 1 },
    (_, i) => axisMax - i * step
  );
  const left = 42;
  const right = 302;
  const top = 12;
  const bottom = 142;
  const yFor = (value: number) =>
    bottom - (value - axisMin) / (axisMax - axisMin) * (bottom - top);
  const dayWidth = (right - left) / 30;
  const dayCounts = new Map<string, number>();
  const dayPositions = new Map<string, number>();

  for (const point of shown) {
    dayCounts.set(point.day, (dayCounts.get(point.day) ?? 0) + 1);
  }

  const plot = shown.map(({ day, kg, id }) => {
    const dayIndex =
      (Date.parse(day) - Date.parse(start)) / 86400000;
    const position = dayPositions.get(day) ?? 0;
    const count = dayCounts.get(day) ?? 1;
    dayPositions.set(day, position + 1);

    return {
      id,
      x: left + dayWidth *
        (dayIndex + (position + 1) / count),
      y: yFor(kg * factor),
    };
  });
  const linePoints = plot.map(p => p.x + ',' + p.y).join(' ');
  const axisLabel = (value: number) => unit === 'st'
    ? formatWeight(value * 0.45359237, 'st')
    : String(Math.round(value * 10) / 10);
  const selected = shown.find(point => point.id === selectedId) ?? shown[shown.length - 1];
  const index = shown.indexOf(selected);

  return (
    <View className="gap-sm">
      {stale ? <Text className="font-body text-subtle">Showing previously loaded weights. Pull down to refresh when connected.</Text> : null}
      {!shown.length ? (
        <View className="gap-sm">
          <Svg width="100%" height={180} viewBox="0 0 320 180">
            {[62, 60, 58, 56, 54].map((kg, i) => {
              const y = top + (bottom - top) * i / 4;
              return (
                <React.Fragment key={kg}>
                  <SvgText x={0} y={y + 3}
                    fill="#999999" fontSize={unit === 'st' ? 7 : 10}>
                    {axisLabel(kg * factor)}
                  </SvgText>
                  <Line x1={left} x2={right}
                    y1={y} y2={y}
                    stroke="#FFFFFF" strokeOpacity={0.12}
                    strokeDasharray="4 4" />
                </React.Fragment>
              );
            })}
            {[0, 7, 14, 21, 29].map((offset, i) => (
              <SvgText key={offset}
                x={left + (right - left) * offset / 29}
                y={167} fill="#999999" fontSize={10}
                textAnchor={i === 0 ? 'start' : i === 4 ? 'end' : 'middle'}>
                {dateLabel(shiftDateKey(start, offset))}
              </SvgText>
            ))}
          </Svg>
          <Text className="font-body text-subtle text-center">
            No weights recorded in the last 30 days.
          </Text>
        </View>
      )
        : (
          <View>
            <View className="flex-row items-center">
              <View className="flex-1" accessibilityLiveRegion="polite">
                <Text className="font-body-semibold text-white text-[24px]">{formatWeight(selected.kg, unit)}</Text>
                <Text className="font-body text-subtle">{dateLabel(selected.day)}{index === shown.length - 1 ? ' · Latest' : ''}</Text>
              </View>
              {shown.length > 1 && [-1, 1].map(step => {
                const target = shown[index + step];
                return (
                  <Pressable key={step} disabled={!target} accessibilityRole="button"
                    accessibilityLabel={step < 0 ? 'Previous measurement' : 'Next measurement'}
                    onPress={() => select(index + step === shown.length - 1 ? null : target.id)}
                    className="items-center justify-center" style={{ width: 44, height: 44, opacity: target ? 1 : 0.3 }}>
                    <Text className="text-white text-[28px]">{step < 0 ? '‹' : '›'}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Svg width="100%" height={180} viewBox="0 0 320 180">
              {ticks.map(value => (
                <React.Fragment key={value}>
                  <SvgText x={0} y={yFor(value) + 3}
                    fill="#999999" fontSize={unit === 'st' ? 7 : 10}>
                    {axisLabel(value)}
                  </SvgText>
                  <Line x1={left} x2={right}
                    y1={yFor(value)} y2={yFor(value)}
                    stroke="#FFFFFF" strokeOpacity={0.12}
                    strokeDasharray="4 4" />
                </React.Fragment>
              ))}
              {plot.length > 1 && (
                <>
                  <Polyline points={linePoints}
                    fill="none" stroke="#C8F55A"
                    strokeWidth={2.5} strokeLinejoin="round"
                    strokeLinecap="round" />
                </>
              )}
              {plot.map(point => (
                <Circle key={point.id}
                  cx={point.x} cy={point.y}
                  r={3} fill="#C8F55A" />
              ))}
              {[0, 10, 20, 29].map((offset, i) => (
                <SvgText key={offset}
                  x={left + (right - left) * offset / 29}
                  y={167} fill="#999999" fontSize={10}
                  textAnchor={i === 0 ? 'start' : i === 3 ? 'end' : 'middle'}>
                  {dateLabel(shiftDateKey(start, offset))}
                </SvgText>
              ))}
            </Svg>
            {shown.length === 1 && <Text className="mt-sm font-body text-subtle">Record another weight to see your trend.</Text>}
          </View>
        )}
      {points.length > WEIGHT_TREND_LIMIT ? <Text className="font-body text-subtle">Showing the latest {WEIGHT_TREND_LIMIT} measurements.</Text> : null}
    </View>
  );
}
