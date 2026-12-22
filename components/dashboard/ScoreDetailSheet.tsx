import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Feather } from '@expo/vector-icons';
import { Modal, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import TodayScoreRings, { type TodayScoreItem } from './TodayScoreRings';
import SkeletonBlock from '../skeleton/SkeletonBlock';
import PillButton from '../ui/PillButton';
import SectionLabel from '../ui/SectionLabel';
import SheetHeader from '../ui/SheetHeader';
import Surface from '../ui/Surface';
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
  items: TodayScoreItem[];
  isPro: boolean;
  entitlementKnown?: boolean;
  userId: string;
  onUpgrade: () => void;
  onDismiss?: () => void;
};

export default function ScoreDetailSheet({ visible, onClose, score, scoreModelVersion, scoreUnavailable = false, baselineBuilding = false, items, isPro, entitlementKnown = true, userId, onUpgrade, onDismiss }: Props) {
  const wasVisible = useRef(false);
  useEffect(() => {
    const dismissed = wasVisible.current && !visible;
    wasVisible.current = visible;
    if (Platform.OS !== 'ios' && dismissed) onDismiss?.();
  }, [visible, onDismiss]);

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
    <Modal visible={visible} transparent animationType={Platform.OS === 'ios' ? 'slide' : 'none'} onRequestClose={onClose} onDismiss={onDismiss}>
      <View style={{ flex: 1, justifyContent: "flex-end" }} className="bg-black/60">
        <Pressable accessibilityRole="button" accessibilityLabel="Close score details" onPress={onClose} style={{ flex: 1 }} />
        <SafeAreaView edges={['bottom']} style={{ height: "80%", maxHeight: "80%", flexShrink: 0, overflow: "hidden", borderCurve: "continuous" }} className="rounded-t-[28px] border-t border-track bg-dark">
          <View style={{ flexShrink: 0, paddingTop: 32 }} className="px-[20px] pb-md">
            <SheetHeader title="Score details" subtitle="Your health, in context." onClose={onClose} />
          </View>

          <ScrollView style={{ flex: 1, minHeight: 0 }} showsVerticalScrollIndicator={false} contentContainerClassName="px-[20px] pb-xl gap-[16px]">
            <Surface>
              <TodayScoreRings layout="compact" score={score} scoreUnavailable={scoreUnavailable} baselineBuilding={baselineBuilding} items={items} scoreModelVersion={scoreModelVersion} missingScore="—" />
            </Surface>

            <Surface className="pb-[8px]">
              <SectionLabel tone="subtle">What feeds each pillar</SectionLabel>
              <View className="mt-sm">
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
            </Surface>

            {!isPro && entitlementKnown ? <Surface variant="focus" className="gap-sm">
              <SectionLabel>{PRO_MOMENTS.score.eyebrow}</SectionLabel>
              <Text className="font-heading text-white text-[24px] leading-[27px] uppercase">{PRO_MOMENTS.score.heading}</Text>
              <Text className="font-body text-subtle text-[15px] leading-[21px]">
                {scoreTrendTease ?? PRO_MOMENTS.score.body}
              </Text>
              <View className="pt-sm">
                <PillButton
                  label={scoreTrendTease ? "See what's driving your score →" : PRO_MOMENTS.score.cta}
                  onPress={onUpgrade}
                />
              </View>
            </Surface> : null}

            <Surface className="gap-md">
              <SectionLabel tone="subtle">Score trends</SectionLabel>
              {isPro ? (
                history.loading ? <ScoreTrendsSkeleton /> : history.error ? null : historyGroups.length > 0 ? (
                  <View className="gap-md">
                    {historyGroups.map((group) => {
                      const points = group.points.slice(-8);
                      return (
                        <View key={group.key} className="gap-xs">
                          {(history.historicalPoints?.length ?? 0) > 0 ? (
                            <Text className="font-body text-subtle text-[13px]">
                              {group.label}
                            </Text>
                          ) : null}
                          <View className="h-[104px] flex-row items-end justify-between gap-[6px]">
                            {points.map((point, index) => {
                              const maximum = getScoreMaximum(point.score_model_version);
                              const latest = group.key === 'current' && index === points.length - 1;
                              return (
                                <View key={point.week_start} accessible accessibilityLabel={`${formatWeek(point.week_start)}, score ${point.total_score} out of ${maximum}`} className="flex-1 items-center justify-end gap-[4px]">
                                  <Text maxFontSizeMultiplier={1.2} className={`font-heading-bold text-[10px] ${latest ? 'text-lime' : 'text-subtle'}`}>{point.total_score}/{maximum}</Text>
                                  <View
                                    style={{ height: Math.max(8, Math.round(Math.min(1, Math.max(0, point.total_score / maximum)) * 64)), borderCurve: 'continuous' }}
                                    className={`w-full rounded-[8px] ${latest ? 'bg-lime' : 'bg-olive-tint'}`}
                                  />
                                  <Text maxFontSizeMultiplier={1.2} numberOfLines={1} className="font-body text-subtle text-[10px]">{formatWeek(point.week_start)}</Text>
                                </View>
                              );
                            })}
                          </View>
                        </View>
                      );
                    })}
                    {(history.historicalPoints?.length ?? 0) > 0 ? (
                      <Text className="font-body text-subtle text-[13px] leading-[18px]">
                        Earlier scores use previous scoring models and are shown separately.
                      </Text>
                    ) : null}
                  </View>
                ) : <Text className="font-body text-subtle text-[15px] leading-[21px]">Your score history will appear after you have a week with logged activity.</Text>
              ) : entitlementKnown ? <LockedPreview title="See your score history" preview="Compare weekly scores side by side to see when your score rose or dipped." onUpgrade={onUpgrade} /> : null}
            </Surface>

            <Surface className="gap-md">
              <SectionLabel tone="subtle">{`${month} report`}</SectionLabel>
              {isPro ? (
                report.loading ? <ReportStatsSkeleton /> : report.error ? null : (
                  <View className="flex-row flex-wrap gap-[8px]">
                    {reportStats.map(([value, label]) => (
                      <View key={label} style={{ borderCurve: 'continuous' }} className="min-h-[76px] basis-[30%] grow items-center justify-center rounded-[16px] bg-surface-raised px-[12px] py-[10px]">
                        <Text numberOfLines={1} adjustsFontSizeToFit className="font-heading text-white text-[26px] leading-[30px] text-center">{value}</Text>
                        <Text className="font-body text-subtle text-[12px] leading-[16px] mt-[2px] text-center">{label}</Text>
                      </View>
                    ))}
                  </View>
                )
              ) : entitlementKnown ? <LockedPreview title="Your monthly report" preview="Review workouts and journal entries alongside average sleep and mood." onUpgrade={onUpgrade} /> : null}
            </Surface>

            <Surface className="gap-md">
              <SectionLabel tone="subtle">Badges</SectionLabel>
              {badgeData.loading ? <BadgesSkeleton /> : badgeData.catalogue.length > 0 ? (
                <View className="gap-sm">
                  {badgeData.earnedCount === 0 ? <Text className="font-body text-subtle text-[15px] leading-[21px]">Complete a check-in or log an activity to earn your first badge.</Text> : null}
                  <View className="flex-row flex-wrap gap-[8px]">
                    {badgeData.catalogue.map((badge) => (
                      <View key={badge.id} accessible accessibilityLabel={`${badge.name}, ${badge.earned ? 'earned' : 'locked'}`}
                        style={{ borderCurve: 'continuous' }}
                        className={`min-h-[76px] basis-[30%] grow items-center justify-center rounded-[16px] px-xs py-sm ${badge.earned ? 'bg-olive-tint' : 'bg-surface-raised opacity-40'}`}>
                        <Text className="text-[20px]">{badge.icon}</Text>
                        <Text className={`font-heading-bold text-[12px] tracking-[1px] uppercase text-center mt-xs ${badge.earned ? 'text-lime' : 'text-subtle'}`}>{badge.name}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              ) : badgeData.earnedCount === 0 ? (
                <View className="flex-row items-center gap-md">
                  <View className="h-[44px] w-[44px] items-center justify-center rounded-full bg-surface-raised">
                    <Text className="text-[22px]">{badgeData.badges[0]?.icon ?? '🏅'}</Text>
                  </View>
                  <View className="flex-1">
                    <Text className="font-heading-bold text-lime text-[13px] tracking-[1.5px] uppercase">{badgeData.badges[0]?.name ?? 'Your first badge'}</Text>
                    <Text className="font-body text-subtle text-[15px] leading-[21px] mt-[2px]">Complete a check-in or log an activity to earn your first badge.</Text>
                  </View>
                </View>
              ) : (
                <View className="flex-row flex-wrap gap-[8px]">
                  {badgeData.badges.slice(0, 6).map((badge) => (
                    <View key={badge.name} style={{ borderCurve: 'continuous' }} className="min-h-[76px] basis-[30%] grow items-center justify-center rounded-[16px] bg-olive-tint px-xs py-sm">
                      <Text className="text-[20px]">{badge.icon}</Text>
                      <Text className="font-heading-bold text-lime text-[12px] tracking-[1px] uppercase text-center mt-xs">{badge.name}</Text>
                    </View>
                  ))}
                </View>
              )}
            </Surface>

            <View className="gap-sm">
              <Pressable onPress={() => void shareReport()} accessibilityRole="button" className="min-h-[48px] flex-row items-center justify-center gap-sm rounded-full bg-surface-raised px-lg active:opacity-80">
                <Feather name="share-2" size={17} color={colors.lime} />
                <Text className="font-heading-bold text-white text-[15px] tracking-[2px] uppercase">Share report</Text>
              </Pressable>
              {shareMessage ? <Text accessibilityLiveRegion="polite" className="font-body text-subtle text-[14px] leading-[20px] text-center">{shareMessage}</Text> : null}
            </View>
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

function PillarSource({ name, detail }: { name: string; detail: string }) {
  return (
    <View className="flex-row items-baseline gap-md border-t border-track py-[12px]">
      <Text className="w-[60px] font-heading-bold text-lime text-[13px] tracking-[2px] uppercase">{name}</Text>
      <Text className="flex-1 font-body text-white text-[15px] leading-[21px]">{detail}</Text>
    </View>
  );
}

function LockedPreview({ title, preview, onUpgrade }: { title: string; preview: string; onUpgrade: () => void }) {
  return (
    <View className="flex-row items-center gap-md">
      <View className="h-[40px] w-[40px] items-center justify-center rounded-full bg-surface-raised">
        <Feather name="lock" size={17} color={colors.textSecondary} />
      </View>
      <Text className="flex-1 font-body text-subtle text-[15px] leading-[21px]">{preview}</Text>
      <Pressable onPress={onUpgrade} accessibilityRole="button" accessibilityLabel={`Unlock ${title}`} className="min-h-[44px] justify-center px-xs active:opacity-70">
        <Text className="font-heading-bold text-lime text-[13px] tracking-[1.5px] uppercase">Unlock</Text>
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
      className="h-[104px] flex-row items-end justify-between gap-[6px]">
      {[38, 52, 44, 64, 48, 60, 54, 68].map((height, index) => (
        <View key={index} className="flex-1 items-center justify-end gap-[4px]">
          <SkeletonBlock width="100%" height={height} radius={8} />
          <SkeletonBlock width={24} height={8} radius={3} />
        </View>
      ))}
    </View>
  );
}

function ReportStatsSkeleton() {
  return (
    <View accessible accessibilityLabel="Preparing monthly report"
      className="flex-row flex-wrap gap-[8px]">
      {Array.from({ length: 6 }, (_, index) => (
        <View key={index} className="min-h-[76px] basis-[30%] grow rounded-[16px] bg-surface-raised px-[12px] py-[10px] gap-xs">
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
      className="flex-row flex-wrap gap-[8px]">
      {Array.from({ length: 6 }, (_, index) => (
        <View key={index} className="min-h-[76px] basis-[30%] grow items-center justify-center rounded-[16px] bg-surface-raised px-xs py-sm gap-xs">
          <SkeletonBlock width={26} height={26} radius={13} />
          <SkeletonBlock width="70%" height={10} radius={3} />
        </View>
      ))}
    </View>
  );
}
