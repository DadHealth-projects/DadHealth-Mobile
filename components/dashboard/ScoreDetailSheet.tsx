import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Feather } from '@expo/vector-icons';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import DadScoreCard, { type ScoreItem } from './DadScoreCard';
import SectionHeader from './SectionHeader';
import SkeletonBlock from '../skeleton/SkeletonBlock';
import { useProgressBadges } from '../../hooks/useProgressBadges';
import { useProgressReport } from '../../hooks/useProgressReport';
import { useDadScoreHistory } from '../../hooks/useDadScoreHistory';
import { PRO_MOMENTS, proScoreTease } from '../../lib/proMoments';
import { shareDadHealthReport } from '../../lib/reportSharing';
import { getScoreMaximum, isDailyHealthV4 } from '../../lib/scorePresentation';
import { colors } from '../../theme';
import { trackEvent } from '../../lib/analytics';

type Props = {
  visible: boolean;
  onClose: () => void;
  score: number | null;
  scoreModelVersion?: string | null;
  scoreUnavailable?: boolean;
  baselineBuilding?: boolean;
  items: ScoreItem[];
  isPro: boolean;
  entitlementKnown?: boolean;
  userId: string;
  onUpgrade: () => void;
  onDismiss?: () => void;
};

export default function ScoreDetailSheet({ visible, onClose, score, scoreModelVersion, scoreUnavailable = false, baselineBuilding = false, items, isPro, entitlementKnown = true, userId, onUpgrade, onDismiss }: Props) {
  const isV4 = isDailyHealthV4(scoreModelVersion);
  const sheetUserId = visible ? userId : undefined;
  const report = useProgressReport(sheetUserId, isPro);
  const badgeData = useProgressBadges(sheetUserId);
  const history = useDadScoreHistory(isPro ? sheetUserId : undefined);
  const historyGroups = useMemo(() => {
    const groups = new Map<string, typeof history.points>();

    for (const point of history.historicalPoints ?? []) {
      const model = point.score_model_version ?? 'legacy';
      const group = groups.get(model) ?? [];
      group.push(point);
      groups.set(model, group);
    }

    const previous = Array.from(groups.entries()).reverse();

    return [
      ...(history.points.length > 0 ? [{
        key: 'current',
        label: 'Current scoring model',
        points: history.points,
      }] : []),
      ...previous.map(([model, points], index) => ({
        key: `previous-${model}`,
        label: previous.length === 1
          ? 'Previous scoring model'
          : `Previous scoring model ${index + 1}`,
        points,
      })),
    ];
  }, [history.points, history.historicalPoints]);

  const [shareMessage, setShareMessage] = useState<string | null>(null);
  const lockViewed = useRef(false);
  useEffect(() => {
    if (!visible || !entitlementKnown || isPro || lockViewed.current) return;
    lockViewed.current = true;
    trackEvent('lock_viewed', { feature: 'score_insights', source: 'score' }, userId);
  }, [entitlementKnown, isPro, userId, visible]);
  const month = useMemo(() => new Date().toLocaleDateString('en-US', { month: 'long' }), []);
  const scoreContextItem = useMemo(
    () => items
      .filter((item) => item.value !== null && item.trend != null && item.trend > 0)
      .sort((left, right) => (right.trend ?? 0) - (left.trend ?? 0))[0] ?? null,
    [items],
  );
  const scoreTrendTease = scoreContextItem?.trend == null
    ? null
    : proScoreTease([scoreContextItem.label, scoreContextItem.trend] as const);
  const reportStats = report.report ? [
    [String(report.report.workouts), 'Workouts'],
    [String(report.report.journal), 'Journal entries'],
    [String(report.report.dadDates), 'Dad Days searches'],
    [report.report.avgSleep == null ? '—' : `${report.report.avgSleep}h`, 'Avg sleep'],
    [String(report.report.streak), 'Day streak'],
    [report.report.avgMood ?? '—', 'Avg mood'],
  ] : [];

  const shareReport = async () => {
    if (isPro && !report.report) {
      setShareMessage('Your monthly report is not available yet.');
      return;
    }
    if (scoreUnavailable || score === null || !Number.isFinite(score)) {
      setShareMessage('Your Dad Health Score is unavailable right now. Please try again.');
      return;
    }

    setShareMessage(await shareDadHealthReport(
      month,
      score,
      isPro ? report.report : null,
      scoreModelVersion
    ));
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} onDismiss={onDismiss}>
      <View className="flex-1 justify-end bg-black/55">
        <Pressable accessibilityRole="button" accessibilityLabel="Close score details" onPress={onClose} className="h-[10%]" />
        <SafeAreaView edges={['bottom']} className="h-[80%] rounded-t-[28px] bg-[#111214]">
          <View className="flex-row items-center justify-between px-lg pt-lg pb-sm">
            <View>
              <Text className="font-heading-bold text-lime text-[19px] tracking-[1px] uppercase">Score details</Text>
              <Text className="font-body text-muted-text text-[14px] mt-xs">Your health, in context.</Text>
            </View>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" className="h-[44px] w-[44px] rounded-full border border-border items-center justify-center">
              <Feather name="x" size={20} color={colors.text} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerClassName="px-lg pb-xl gap-lg">
            <DadScoreCard score={score} scoreUnavailable={scoreUnavailable} baselineBuilding={baselineBuilding} items={items} scoreModelVersion={scoreModelVersion} missingScore="—" title="Dad Health Score" scoreLabel="of 100" compactBottom />

            <View>
              <SectionHeader title="What feeds each pillar" className="mb-sm" />
              <PillarSource name="Mind" detail={isV4
                  ? "Daily check-ins, Mind Reset, journaling and Mind activities."
                  : "Daily mood and stress check-ins, journal entries and manual Mind activity logs."} />
              <PillarSource name="Body" detail={isV4
                  ? "Daily check-ins, movement, exercise and sleep."
                  : "Workout sessions, manual Body activity logs, sleep and connected activity."} />
              <PillarSource name="Bond" detail={isV4
                  ? "Daily check-ins, Bond activities, journaling and completed Present Dad sessions."
                  : "Manual Bond activity logs, journaling and completed Present Dad sessions."} />
            </View>

            {!isPro && entitlementKnown ? <View className="border-y border-border py-md">
              <Text className="font-heading-bold text-lime text-[11px] tracking-label uppercase">{PRO_MOMENTS.score.eyebrow}</Text>
              <Text className="font-heading-bold text-white text-[16px] uppercase mt-xs">{PRO_MOMENTS.score.heading}</Text>
              <Text className="font-body text-muted-text text-[14px] leading-[18px] mt-xs">
                {scoreTrendTease ?? PRO_MOMENTS.score.body}
              </Text>
              <Pressable onPress={onUpgrade} accessibilityRole="button" className="min-h-[42px] self-start justify-center border-b border-lime mt-sm">
                <Text className="font-heading-bold text-lime text-[11px] uppercase">
                  {scoreTrendTease ? "See what's driving your score →" : PRO_MOMENTS.score.cta}
                </Text>
              </Pressable>
            </View> : null}

            <View>
              <SectionHeader title="Score trends" className="mb-sm" />
              {isPro ? (
                history.loading ? <ScoreTrendsSkeleton /> : history.error ? <Text className="font-body text-muted-text text-[14px]">Your score history is unavailable right now. Please try again.</Text> : historyGroups.length > 0 ? (
                  <View className="gap-md">
                    {historyGroups.map((group) => (
                      <View key={group.key}>
                        {(history.historicalPoints?.length ?? 0) > 0 ? (
                          <Text className="font-body text-muted-text text-[12px] mb-xs">
                            {group.label}
                          </Text>
                        ) : null}
                        <View className="h-[90px] flex-row items-end justify-between gap-xs border-b border-border pb-xs">
                          {group.points.slice(-8).map((point) => (
                            <View key={point.week_start} accessible accessibilityLabel={`${formatWeek(point.week_start)}, score ${point.total_score} out of ${getScoreMaximum(point.score_model_version)}`} className="flex-1 items-center justify-end gap-xs">
                              <Text className="font-heading-bold text-lime text-[9px]">{point.total_score}/{getScoreMaximum(point.score_model_version)}</Text>
                              <View className="w-full max-w-[22px] rounded-t-[3px] bg-lime" style={{ height: Math.max(6, Math.round(Math.min(1, Math.max(0, point.total_score / getScoreMaximum(point.score_model_version))) * 65)) }} />
                              <Text className="font-heading-bold text-muted-text text-[8px]">{formatWeek(point.week_start)}</Text>
                            </View>
                          ))}
                        </View>
                      </View>
                    ))}
                    {(history.historicalPoints?.length ?? 0) > 0 ? (
                      <Text className="font-body text-muted-text text-[12px]">
                        Earlier scores use previous scoring models and are shown separately.
                      </Text>
                    ) : null}
                  </View>
                ) : <Text className="font-body text-muted-text text-[14px]">Your score history will appear after you have a week with logged activity.</Text>
              ) : entitlementKnown ? <LockedPreview title="See your score history" onUpgrade={onUpgrade} /> : null}
            </View>

            <View>
              <SectionHeader title={`${month} report`} className="mb-sm" />
              {isPro ? (
                report.loading ? <ReportStatsSkeleton /> : report.error ? <Text className="font-body text-muted-text text-[14px]">Your report is unavailable right now. Please try again.</Text> : (
                  <View className="flex-row flex-wrap gap-sm">
                    {reportStats.map(([value, label]) => (
                      <View key={label} className="min-h-[72px] basis-[31%] grow border border-border px-sm py-sm">
                        <Text className="font-heading-bold text-lime text-[18px]">{value}</Text>
                        <Text className="font-heading-bold text-muted-text text-[9px] uppercase mt-xs">{label}</Text>
                      </View>
                    ))}
                  </View>
                )
              ) : entitlementKnown ? <LockedPreview title="Your monthly report" onUpgrade={onUpgrade} /> : null}
            </View>

            <View>
              <SectionHeader title="Badges" className="mb-sm" />
              {badgeData.loading ? <BadgesSkeleton /> : badgeData.catalogue.length > 0 ? (
                <View className="gap-sm">
                  {badgeData.earnedCount === 0 ? <Text className="font-body text-muted-text text-[14px] leading-[20px]">Complete a check-in or log an activity to earn your first badge.</Text> : null}
                  <View className="flex-row flex-wrap gap-sm">
                    {badgeData.catalogue.map((badge) => (
                      <View key={badge.id} accessible accessibilityLabel={`${badge.name}, ${badge.earned ? 'earned' : 'locked'}`}
                        className={`min-h-[66px] basis-[31%] grow items-center justify-center border px-xs py-xs ${badge.earned ? 'border-lime/20' : 'border-border opacity-40'}`}>
                        <Text className="text-[18px]">{badge.icon}</Text>
                        <Text className={`font-heading-bold text-[11px] uppercase text-center mt-xs ${badge.earned ? 'text-lime' : 'text-muted-text'}`}>{badge.name}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              ) : badgeData.earnedCount === 0 ? (
                <View className="flex-row items-center gap-sm border-y border-border py-sm">
                  <Text className="text-[22px]">{badgeData.badges[0]?.icon ?? '🏅'}</Text>
                  <View className="flex-1">
                    <Text className="font-heading-bold text-lime text-[10px] uppercase">{badgeData.badges[0]?.name ?? 'Your first badge'}</Text>
                    <Text className="font-body text-muted-text text-[14px] leading-[20px] mt-xs">Complete a check-in or log an activity to earn your first badge.</Text>
                  </View>
                </View>
              ) : (
                <View className="flex-row flex-wrap gap-sm">
                  {badgeData.badges.slice(0, 6).map((badge) => (
                    <View key={badge.name} className="min-h-[66px] basis-[31%] grow items-center justify-center border border-lime/20 px-xs py-xs">
                      <Text className="text-[18px]">{badge.icon}</Text>
                      <Text className="font-heading-bold text-lime text-[11px] uppercase text-center mt-xs">{badge.name}</Text>
                    </View>
                  ))}
                </View>
              )}
            </View>

            <View>
              <Pressable onPress={() => void shareReport()} accessibilityRole="button" className="min-h-[44px] flex-row items-center gap-sm self-start border-b border-lime">
                <Feather name="share-2" size={15} color={colors.lime} />
                <Text className="font-heading-bold text-lime text-[11px] uppercase">Share report</Text>
              </Pressable>
              {shareMessage ? <Text className="font-body text-muted-text text-[14px] leading-[20px] mt-sm">{shareMessage}</Text> : null}
            </View>
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

function PillarSource({ name, detail }: { name: string; detail: string }) {
  return (
    <View className="flex-row items-baseline gap-md border-b border-border py-sm">
      <Text className="w-[54px] font-heading-bold text-lime text-[10px] uppercase">{name}</Text>
      <Text className="flex-1 font-body text-muted-text text-[14px] leading-[17px]">{detail}</Text>
    </View>
  );
}

function LockedPreview({ title, onUpgrade }: { title: string; onUpgrade: () => void }) {
  return (
    <View className="flex-row items-center gap-sm border-y border-border py-md">
      <Feather name="lock" size={15} color={colors.lime} />
      <Text className="flex-1 font-body text-muted-text text-[14px]">{title} is included with Dad Health Pro.</Text>
      <Pressable onPress={onUpgrade} accessibilityRole="button" className="min-h-[40px] justify-center">
        <Text className="font-heading-bold text-lime text-[10px] uppercase">Unlock</Text>
      </Pressable>
    </View>
  );
}

function formatWeek(value: string) {
  const date = new Date(`${value}T12:00:00`);
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}


function ScoreTrendsSkeleton() {
  return (
    <View accessible accessibilityLabel="Preparing score trends"
      className="h-[90px] flex-row items-end justify-between gap-xs border-b border-border pb-xs">
      {[38, 52, 44, 64, 48, 60, 54, 68].map((height, index) => (
        <View key={index} className="flex-1 items-center justify-end gap-xs">
          <SkeletonBlock width={22} height={height} radius={3} />
          <SkeletonBlock width={24} height={8} radius={3} />
        </View>
      ))}
    </View>
  );
}

function ReportStatsSkeleton() {
  return (
    <View accessible accessibilityLabel="Preparing monthly report"
      className="flex-row flex-wrap gap-sm">
      {Array.from({ length: 6 }, (_, index) => (
        <View key={index} className="min-h-[72px] basis-[31%] grow border border-border px-sm py-sm gap-xs">
          <SkeletonBlock width="45%" height={22} radius={4} />
          <SkeletonBlock width="80%" height={10} radius={3} />
        </View>
      ))}
    </View>
  );
}

function BadgesSkeleton() {
  return (
    <View accessible accessibilityLabel="Preparing badges"
      className="flex-row flex-wrap gap-sm">
      {Array.from({ length: 6 }, (_, index) => (
        <View key={index} className="min-h-[66px] basis-[31%] grow items-center justify-center border border-border px-xs py-xs gap-xs">
          <SkeletonBlock width={26} height={26} radius={13} />
          <SkeletonBlock width="70%" height={10} radius={3} />
        </View>
      ))}
    </View>
  );
}
