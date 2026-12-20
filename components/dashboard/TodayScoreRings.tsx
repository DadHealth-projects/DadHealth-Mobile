import React, { memo, useEffect, useRef } from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';

import ScoreRings, { type RingPillar } from '../ui/ScoreRings';
import { getScoreBand, getScoreMaximum, isDailyHealthV4 } from '../../lib/scorePresentation';
import { formatScoreTrend } from '../../lib/scoreTrends';
import { trackEvent } from '../../lib/analytics';
import { colors, pillarColors } from '../../theme';

export type TodayScoreItem = {
  /** 'Mind' | 'Body' | 'Bond' */
  label: string;
  value: number | null;
  trend?: number | null;
  highlighted?: boolean;
  warning?: boolean;
  showNeutralTrend?: boolean;
};

type TodayScoreRingsProps = {
  score: number | null;
  items: TodayScoreItem[];
  scoreModelVersion?: string | null;
  scoreUnavailable?: boolean;
  baselineBuilding?: boolean;
  missingScore?: string;
  /** Label of the link into score details; shown with a lock when insights are locked. */
  proTease?: string;
  proTeaseLocked?: boolean;
  userId?: string;
  onInsightsPress?: () => void;
  onViewReport?: () => void;
  onPillarPress?: (pillar: RingPillar) => void;
  accessibilityLabel?: string;
  /** Today hero, full score details, or compact tab summary. */
  layout?: 'hero' | 'compact' | 'section';
  highlight?: RingPillar;
};

const pillarKey = (label: string) => label.toLowerCase() as RingPillar;

/** Today's Rings hero: concentric pillar rings, overall score and pillar tiles (mockup 01). */
function TodayScoreRings({
  score,
  items,
  scoreModelVersion,
  scoreUnavailable = false,
  baselineBuilding = false,
  proTease,
  proTeaseLocked = false,
  userId,
  onInsightsPress,
  onViewReport,
  onPillarPress,
  accessibilityLabel,
  layout = 'hero',
  highlight,
}: TodayScoreRingsProps) {
  const { width, fontScale } = useWindowDimensions();
  const ringSize = Math.round(Math.min(244, Math.max(164, width * 0.54)));
  const isV4 = isDailyHealthV4(scoreModelVersion);
  const maximum = getScoreMaximum(scoreModelVersion);
  const band = isV4 && !scoreUnavailable ? getScoreBand(score) : null;
  const scoreMissing = scoreUnavailable || score === null;
  const shownScore = scoreUnavailable ? 'Unavailable' : score ?? 'Not scored yet';
  const values = { mind: null, body: null, bond: null } as Record<RingPillar, number | null>;
  if (!scoreUnavailable) items.forEach((item) => { values[pillarKey(item.label)] = item.value; });

  const lockViewed = useRef(false);
  useEffect(() => {
    if (!proTease || !proTeaseLocked || lockViewed.current) return;
    lockViewed.current = true;
    trackEvent('lock_viewed', { feature: 'score_insights', source: 'score' }, userId);
  }, [proTease, proTeaseLocked, userId]);

  const valueText = (value: number | null) =>
    scoreUnavailable ? 'Unavailable' : value === null ? 'No score' : `${value}${isV4 ? '' : '%'}`;
  const summary = `Dad Health Score ${shownScore} of ${maximum}${band ? `, ${band}` : ''}. ` +
    items.map((item) => `${item.label} ${valueText(item.value)}`).join(', ');
  const Ring = onInsightsPress ? Pressable : View;
  const trendText = (item: TodayScoreItem) => {
    const showTrend = !baselineBuilding && !scoreUnavailable && item.value !== null
      && (item.trend != null || item.showNeutralTrend);
    if (!showTrend) return null;
    const trend = formatScoreTrend(item.trend);
    return `${trend.arrow}${trend.change == null ? '' : ` ${trend.change} pts`}`;
  };
  const status = scoreUnavailable ? (
    <Text accessibilityLiveRegion="polite" className="font-body text-subtle text-[14px] leading-[20px] text-center">
      Dad Health Score unavailable. Pull to refresh.
    </Text>
  ) : baselineBuilding ? (
    <Text accessibilityLiveRegion="polite" className="font-heading-bold text-subtle text-[13px] tracking-[2px] uppercase text-center">
      Building first 7 day trend
    </Text>
  ) : null;

  if (layout === 'section') {
    // Leave room for the screen gutters, card padding, gap and scaled score rows.
    const ringSpace = width - 102 - 168 * Math.max(1, fontScale);
    const stacked = fontScale > 1.3 || ringSpace < 84;
    const size = stacked ? 124 : Math.round(Math.min(128, ringSpace));
    return (
      <View
        className="rounded-[24px] border border-track bg-surface"
        style={{ paddingHorizontal: 20, paddingVertical: 16, gap: 12 }}
      >
        <Text className="font-heading-bold text-lime text-[15px] tracking-[1.5px] uppercase">Dad Health Score</Text>
        <View accessible
          accessibilityLabel={[`Dad Health Score: ${shownScore}`,
            ...items.map(item => [item.label, valueText(item.value), trendText(item)].filter(Boolean).join(' ')),
          ].filter(Boolean).join('. ')}
          className={stacked ? 'items-center gap-sm' : 'flex-row items-center gap-[12px]'}>
          <ScoreRings size={size} values={values} scoreModelVersion={scoreModelVersion} highlight={highlight}>
            <Text numberOfLines={scoreMissing ? 2 : 1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}
              style={{ maxWidth: size * 0.5, fontSize: scoreMissing ? 10 : size * 0.3 }}
              className={scoreMissing ? 'text-center font-body text-subtle' : 'font-heading text-white'}>
              {shownScore}
            </Text>
          </ScoreRings>
          <View className={stacked ? 'w-full gap-xs' : 'flex-1 gap-xs'}>
            {items.map(item => {
              const pillar = pillarKey(item.label);
              const selected = highlight === pillar;
              const value = values[pillar];
              const trend = !baselineBuilding && value !== null && item.trend != null
                ? formatScoreTrend(item.trend) : null;
              return (
                <View key={pillar} className="flex-row items-center gap-[8px] rounded-[12px] px-[8px] min-h-[38px]"
                  style={{ backgroundColor: selected ? colors.oliveTint : undefined, opacity: highlight && !selected ? 0.4 : 1 }}>
                  <View className="h-[8px] w-[8px] rounded-full" style={{ backgroundColor: pillarColors[pillar] }} />
                  <Text className="min-w-[42px] font-heading-bold text-white text-[14px] tracking-[1px] uppercase">{item.label}</Text>
                  <Text numberOfLines={1} adjustsFontSizeToFit className={value === null
                    ? 'flex-shrink font-body text-subtle text-[12px]' : 'min-w-[28px] font-heading text-white text-[24px]'}>
                    {value ?? valueText(null)}
                  </Text>
                  {trend && trend.change !== null ? (
                    <Text numberOfLines={1} adjustsFontSizeToFit className="flex-shrink font-body text-[13px]"
                      style={{ color: highlight && !selected ? colors.text : colors.lime }}>
                      {trend.change === 0 ? 'steady' : `${trend.arrow === '↑' ? 'up' : 'down'} ${trend.change}`}
                    </Text>
                  ) : null}
                </View>
              );
            })}
          </View>
        </View>
        {status}
        {onViewReport && (
          <Pressable accessibilityRole="button" accessibilityLabel="View your report" onPress={onViewReport}
            className="self-center min-h-[44px] flex-row items-center gap-xs px-xs active:opacity-70">
            <Text className="font-heading-bold text-subtle text-[13px] tracking-[2px] uppercase">View your report</Text>
            <Feather name="chevron-right" size={15} color={colors.textSecondary} />
          </Pressable>
        )}
      </View>
    );
  }

  if (layout === 'compact') {
    const compactSize = Math.round(Math.min(156, Math.max(124, width * 0.35)));
    const stacked = fontScale > 1.3 || width < 390;
    return (
      <View className="gap-md">
        <View className={stacked ? 'items-center gap-md' : 'flex-row items-center gap-[18px]'}>
          <View accessible accessibilityLabel={summary}>
            <ScoreRings size={compactSize} values={values} scoreModelVersion={scoreModelVersion}>
              <Text
                numberOfLines={scoreMissing ? 2 : 1}
                adjustsFontSizeToFit
                maxFontSizeMultiplier={1.2}
                style={{
                  fontSize: scoreMissing ? 10 : compactSize * 0.26,
                  lineHeight: scoreMissing ? 13 : compactSize * 0.30,
                  maxWidth: scoreMissing ? compactSize * 0.52 : undefined,
                  textAlign: 'center',
                }}
                className={scoreMissing ? 'font-body text-subtle' : 'font-heading text-white'}
              >
                {shownScore}
              </Text>
              {!scoreUnavailable && score !== null ? (
                <Text maxFontSizeMultiplier={1.2} className="font-heading-bold text-subtle text-[10px] tracking-[1.5px] uppercase">
                  of {maximum}
                </Text>
              ) : null}
            </ScoreRings>
          </View>
          <View className={stacked ? 'w-full gap-[4px]' : 'flex-1 min-w-0 gap-[4px]'}>
            {band ? (
              <Text className="font-heading-bold text-lime text-[13px] tracking-[2px] uppercase mb-[2px]">{band}</Text>
            ) : null}
            {items.map((item) => {
              const trend = trendText(item);
              const showWarning = !baselineBuilding && !scoreUnavailable && item.warning;
              return (
                <View
                  key={item.label}
                  accessible
                  accessibilityLabel={`${item.label} ${valueText(item.value)}${trend ? `, ${trend.replace('pts', 'points')}` : ''}`}
                  style={{ backgroundColor: showWarning ? colors.warningTint : highlight === pillarKey(item.label) ? colors.oliveTint : undefined, borderCurve: 'continuous' }}
                  className="w-full min-h-[36px] flex-row items-center gap-[4px] rounded-[12px] px-[6px]"
                >
                  <View className="h-[9px] w-[9px] rounded-full" style={{ backgroundColor: pillarColors[pillarKey(item.label)] }} />
                  <Text numberOfLines={1} adjustsFontSizeToFit className="flex-1 min-w-0 font-heading-bold text-white text-[13px] tracking-[1px] uppercase">
                    {item.label}
                  </Text>
                  <Text numberOfLines={1} adjustsFontSizeToFit className={scoreUnavailable || item.value === null
                      ? 'w-[48%] font-body text-subtle text-[12px] leading-[17px] text-right'
                      : 'w-[30%] font-heading text-white text-[26px] leading-[30px] text-right'}>
                    {valueText(item.value)}
                  </Text>
                  {trend ? <Text numberOfLines={1} adjustsFontSizeToFit className="w-[32%] font-heading-bold text-lime text-[13px] text-right">{trend}</Text> : null}
                </View>
              );
            })}
          </View>
        </View>
        {status}
      </View>
    );
  }

  return (
    <View className="gap-lg">
      <View className="items-center gap-md">
        <Ring
          onPress={onInsightsPress}
          accessibilityRole={onInsightsPress ? 'button' : undefined}
          accessibilityLabel={onInsightsPress ? `${accessibilityLabel ?? 'Open Dad Health Score details'}. ${summary}` : summary}
          accessible
        >
          <ScoreRings size={ringSize} values={values} scoreModelVersion={scoreModelVersion}>
            <Text
              numberOfLines={scoreMissing ? 2 : 1}
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.2}
              style={{
                fontSize: scoreMissing ? 14 : ringSize * 0.25,
                lineHeight: scoreMissing ? 18 : ringSize * 0.29,
                maxWidth: scoreMissing ? ringSize * 0.52 : undefined,
                textAlign: 'center',
              }}
              className={scoreMissing ? 'font-body text-subtle' : 'font-heading text-white'}
            >
              {shownScore}
            </Text>
            {!scoreUnavailable && score !== null ? (
              <Text maxFontSizeMultiplier={1.2} className="font-heading-bold text-subtle text-[11px] tracking-[1.5px] uppercase">
                of {maximum}
              </Text>
            ) : null}
          </ScoreRings>
        </Ring>

        {band || (proTease && onInsightsPress) ? (
          <View className="flex-row flex-wrap items-center justify-center gap-x-sm">
            {band ? (
              <Text className="font-heading-bold text-lime text-[13px] tracking-[2px] uppercase">{band}</Text>
            ) : null}
            {proTease && onInsightsPress ? (
              <Pressable
                onPress={onInsightsPress}
                accessibilityRole="button"
                accessibilityLabel={proTeaseLocked ? `${proTease}, Pro feature` : proTease}
                className="min-h-[44px] flex-row items-center gap-xs px-xs active:opacity-70"
              >
                {proTeaseLocked ? <Feather name="lock" size={13} color={colors.textSecondary} /> : null}
                <Text className="font-heading-bold text-subtle text-[13px] tracking-[2px] uppercase">{proTease}</Text>
                <Feather name="chevron-right" size={15} color={colors.textSecondary} />
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {status}
      </View>

      <View className="flex-row flex-wrap gap-[10px]">
        {items.map((item) => {
          const pillar = pillarKey(item.label);
          const trend = formatScoreTrend(item.trend);
          const showTrend = !baselineBuilding && !scoreUnavailable && item.value !== null
            && (item.trend != null || item.showNeutralTrend);
          const showWarning = !baselineBuilding && !scoreUnavailable && item.warning;
          const isWeakest = !scoreUnavailable && item.value !== null && item.highlighted;
          const Tile = onPillarPress ? Pressable : View;
          return (
            <Tile
              key={item.label}
              onPress={onPillarPress ? () => onPillarPress(pillar) : undefined}
              accessibilityRole={onPillarPress ? 'button' : undefined}
              accessibilityLabel={`${item.label} ${valueText(item.value)}${showTrend ? `, ${trend.arrow}${trend.change == null ? '' : ` ${trend.change} ${trend.change === 1 ? 'point' : 'points'}`}` : ''}`}
              style={{
                flexGrow: 1,
                flexBasis: fontScale > 1.3 ? '100%' : 0,
                borderCurve: 'continuous',
                backgroundColor: showWarning
                  ? colors.warningTint
                  : highlight === pillar || isWeakest
                    ? colors.oliveTint
                    : colors.surface,
              }}
              className="min-h-[76px] rounded-[20px] px-[14px] py-[12px] active:opacity-80"
            >
              <View className="flex-row items-center gap-[6px]">
                <View className="h-[8px] w-[8px] rounded-full" style={{ backgroundColor: pillarColors[pillar] }} />
                <Text numberOfLines={1} className="flex-shrink font-heading-bold text-subtle text-[13px] tracking-[2px] uppercase">
                  {item.label}
                </Text>
              </View>
              <Text numberOfLines={1} adjustsFontSizeToFit className={scoreUnavailable || item.value === null
                    ? 'font-body text-subtle text-[13px] leading-[36px]'
                    : 'font-heading text-white text-[32px] leading-[36px]'}>
                {valueText(item.value)}
              </Text>
              {showTrend ? (
                <Text className="font-heading-bold text-lime text-[12px]">
                  {trend.arrow}{trend.change == null ? '' : ` ${trend.change} pts`}
                </Text>
              ) : null}
            </Tile>
          );
        })}
      </View>
    </View>
  );
}

export default memo(TodayScoreRings);
