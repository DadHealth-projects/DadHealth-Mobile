import ButtonLoadingLine from '../ui/ButtonLoadingLine';
import React, { useEffect, useRef, useState } from 'react';
import { shareWeeklyDadHealthReport } from '../../lib/weeklyReportSharing';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { Modal, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '../../theme';
import { getScoreMaximum } from '../../lib/scorePresentation';
import { trackEvent } from '../../lib/analytics';
import { displayReportValue, reportHeadline, reportChange, overallReportChange, reportFocus, reportProtection, reportStreakLabel, type ReportFocusPillar } from '../../lib/weeklyReportPresentation';
import { reportDates, type SavedWeeklyReport } from '../../lib/weeklyReport';
import type { EmptyReason } from '../../hooks/useWeeklyReport';
import PillButton from '../ui/PillButton';
import ScoreRings from '../ui/ScoreRings';
import SectionLabel from '../ui/SectionLabel';
import SheetHeader from '../ui/SheetHeader';
import Surface from '../ui/Surface';

type Props = { visible: boolean; report: SavedWeeklyReport | null; loading: boolean; error: string | null;
  empty: boolean; emptyReason?: EmptyReason | null; userId: string; accountName?: string; onClose: () => void; onDismiss: () => void; onShow?: () => void;
  onRetry: () => void; onUpgrade: () => void; onFocus: (pillar: ReportFocusPillar) => void };

/** Saved pillar score for the rings, rounded as displayed; Free projections never pass pillar values. */
function savedPillar(report: SavedWeeklyReport, name: string) {
  if (report.access !== 'pro') return null;
  const score = report.pillars.find((pillar) => pillar.name.toLowerCase() === name)?.score;
  return score?.state === 'available' ? Math.round(score.value) : null;
}

export default function WeeklyReportSheet({ visible, report, loading, error, empty, emptyReason,
  userId, accountName, onClose, onDismiss, onShow, onUpgrade, onFocus }: Props) {
  const lockKey = useRef('');
  const [preparingExport, setPreparingExport] = useState(false);

  const exportSequence = useRef(0);
  const exportInFlight = useRef(false);
  const exportMounted = useRef(false);

  useEffect(() => {
    exportMounted.current = true;

    return () => {
      exportMounted.current = false;
    };
  }, []);

  useEffect(() => {
    ++exportSequence.current;

    return () => {
      ++exportSequence.current;
    };
  }, [visible, userId, report]);

  const saveReport = async () => {
    if (!visible || !report || exportInFlight.current) return;

    const sequence = ++exportSequence.current;
    const isCurrent = () => sequence === exportSequence.current;

    exportInFlight.current = true;
    setPreparingExport(true);

    try {
      await shareWeeklyDadHealthReport(report, isCurrent);
    } finally {
      exportInFlight.current = false;

      if (exportMounted.current) setPreparingExport(false);
    }
  };
  useEffect(() => {
    const key = `${userId}:${report?.weekStart}`;
    if (visible && report?.access === 'free' && lockKey.current !== key) {
      lockKey.current = key;
      trackEvent('lock_viewed', { feature: 'weekly_report', source: 'weeklyReport' }, userId);
    }
  }, [visible, report, userId]);
  // Android's non-animated modal is removed on the closing commit; iOS uses
  // native onDismiss for its slide transition. No timer-based navigation.
  const wasVisible = useRef(false);
  useEffect(() => {
    if (Platform.OS !== 'ios' && wasVisible.current && !visible) onDismiss();
    wasVisible.current = visible;
  }, [visible, onDismiss]);
  const detail = report?.access === 'pro' ? report.details : undefined;
  const headline = report ? reportHeadline(report) : null;
  const headlineTitle = headline?.title.replace(/, Dad\./g, () =>
    accountName?.trim() ? `, ${accountName.trim()}.` : '.');
  const focus = report ? reportFocus(report) : null;
  const overall = report ? overallReportChange(report) : null;
  const maximum = getScoreMaximum(report?.scoreModelVersion);
  const pillarDot: Record<string, string> = { mind: colors.lime, body: colors.text, bond: colors.olive };
  return <Modal visible={visible} transparent animationType={Platform.OS === 'ios' ? 'slide' : 'none'}
    onRequestClose={onClose} onDismiss={onDismiss} onShow={onShow}>
    <View style={{ flex: 1, justifyContent: "flex-end" }} className="bg-black/60">
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close weekly report" style={{ flex: 1 }} />
      <SafeAreaView edges={['bottom']} style={{ height: "80%", maxHeight: "80%", flexShrink: 0, overflow: "hidden", borderCurve: "continuous" }} className="rounded-t-[28px] border-t border-track bg-dark">
        <View style={{ flexShrink: 0, paddingTop: 32 }} className="px-[20px] pb-md">
          <SheetHeader
            title="Your week in Dad Health"
            subtitle={report ? reportDates(report.weekStart, report.weekEndExclusive) : 'Your weekly summary.'}
            onClose={onClose}
          />
        </View>
        <ScrollView style={{ flex: 1, minHeight: 0 }}
          contentContainerClassName="px-[20px] pb-xl gap-[16px]"
          contentContainerStyle={!report ? { flexGrow: 1, justifyContent: 'center' } : undefined}
          showsVerticalScrollIndicator={false}>
          {!report ? <View className="min-h-[160px] justify-center gap-sm">
            {loading && !empty ? (
              <View accessibilityLabel="Preparing weekly report" className="gap-md">
                <View className="h-[28px] w-3/4 rounded-[10px] bg-surface" />
                <View className="h-[160px] rounded-[24px] bg-surface" />
                <View className="h-[96px] rounded-[24px] bg-surface" />
              </View>
            ) : error ? null : empty ? (
              <Surface className="items-center gap-sm py-[28px]">
                <View className="h-[52px] w-[52px] items-center justify-center rounded-full bg-olive-tint">
                  <Feather name="calendar" size={24} color={colors.lime} />
                </View>
                <Text className="font-heading text-white text-[26px] leading-[29px] uppercase text-center">
                  {emptyReason === 'not_released' ? 'Your next weekly report' : 'Your week in review'}
                </Text>
                <Text className="font-body text-subtle text-[15px] leading-[21px] text-center">
                  {emptyReason === 'not_released'
                    ? 'Your next weekly report will be ready on Sunday at 6pm UK time.'
                    : emptyReason === 'snapshot_missing'
                      ? 'Your weekly summary will appear here once your report has been published.'
                      : 'Your weekly summary will appear here when ready.'}
                </Text>
                {emptyReason !== 'not_released' ? (
                  <Text className="font-body text-subtle text-[13px] text-center">
                    Reports are published Sundays at 6pm UK time.
                  </Text>
                ) : null}
              </Surface>
            ) : null}
          </View> : <>
            {report.access === 'pro' ? <View className="gap-xs">
              <Text className="font-heading text-white text-[28px] leading-[31px] uppercase">{headlineTitle}</Text>
              {headline?.body ? <Text className="font-body text-subtle text-[15px] leading-[21px]">{headline.body}</Text> : null}
            </View> : null}
            <Surface className="flex-row items-center gap-[18px]">
              <View accessible accessibilityLabel={`Dad Health score ${displayReportValue(report.totalScore)} out of ${maximum}`}>
                <ScoreRings
                  size={120}
                  scoreModelVersion={report.scoreModelVersion}
                  values={{ mind: savedPillar(report, 'mind'), body: savedPillar(report, 'body'), bond: savedPillar(report, 'bond') }}
                >
                  <Text numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2} className="font-heading text-white text-[36px] leading-[40px]">{displayReportValue(report.totalScore)}</Text>
                  <Text maxFontSizeMultiplier={1.2} className="font-heading-bold text-subtle text-[10px] tracking-[1.5px] uppercase">/{maximum}</Text>
                </ScoreRings>
              </View>
              <View className="flex-1 gap-xs">
                <SectionLabel tone="subtle">Dad Health score</SectionLabel>
                {overall ? <Text className="font-heading-bold text-[17px] leading-[22px]" style={{ color: report.overallChange?.state === 'available' && report.overallChange.value > 0 ? colors.lime : colors.text }}>{overall}</Text> : null}
              </View>
            </Surface>
            {report.access === 'pro' ? <Surface className="py-[6px]">
              {report.pillars.map((pillar, index) => { const change = reportChange(report, pillar.change); return <View key={pillar.name}
                className={`min-h-[52px] flex-row items-center gap-[10px] py-[10px] ${index ? 'border-t border-track' : ''}`}>
                <View className="h-[9px] w-[9px] rounded-full" style={{ backgroundColor: pillarDot[pillar.name.toLowerCase()] }} />
                <Text className="flex-1 font-heading-bold text-white text-[14px] tracking-[2px] uppercase">{pillar.name}</Text>
                {report.access === 'pro' ? <Text className="font-heading text-white text-[24px] leading-[28px]">{displayReportValue(pillar.score)}<Text className="font-body text-subtle text-[12px]"> /{maximum}</Text></Text> : null}
                {change ? <Text className="font-body-semibold text-[14px]" style={{ color: pillar.change.state === 'available' && pillar.change.value > 0 ? colors.lime : colors.text }}>{change}</Text> : null}
              </View>; })}
            </Surface> : null}
            {detail ? <>
              <View className="flex-row gap-[10px]">
                {([[detail.workouts, 'workout', 'workouts'], [detail.bondSessions, 'Bond session', 'Bond sessions'], [detail.checkins, 'check-in', 'check-ins']] as const).map(([measurement, singular, plural]) =>
                  <View key={plural} style={{ borderCurve: 'continuous' }} className="flex-1 rounded-[20px] bg-surface px-[12px] py-[14px] gap-[2px]">
                    <Text className="font-heading text-white text-[28px] leading-[32px]">{displayReportValue(measurement)}</Text>
                    <Text className="font-body text-subtle text-[14px] leading-[19px]">{measurement.state === 'available' && measurement.value === 1 ? singular : plural}</Text>
                  </View>)}
              </View>
              <Surface className="gap-xs">
                <Text className="font-heading text-white text-[26px] leading-[29px] uppercase">{reportStreakLabel(detail.streak.days)}</Text>
                <Text className="font-body text-subtle text-[14px] leading-[20px]">At report time</Text>
                {detail.streak.protectedDates.length ? <View className="mt-sm gap-xs border-t border-track pt-md">
                  <View className="flex-row items-center gap-xs">
                    <MaterialCommunityIcons name="snowflake" size={20} color="#9DDFFF" />
                    <Text className="font-heading-bold text-[15px] tracking-[1.5px] uppercase" style={{ color: '#9DDFFF' }}>Streak protected</Text>
                  </View>
                  {detail.streak.protectedDates.map(date => <View key={date}>
                    <Text className="font-body text-white text-[14px] leading-[20px]">{reportProtection(date)}</Text>
                    <Text className="font-body text-subtle text-[12px] mt-[2px]">{new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}</Text>
                  </View>)}
                </View> : null}
              </Surface>
            </> : report.access === 'free' ? <>
              <Surface variant="focus" className="items-center gap-sm py-[28px]">
                <View className="h-[52px] w-[52px] items-center justify-center rounded-full bg-surface-raised">
                  <Feather name="lock" size={22} color={colors.textSecondary} />
                </View>
                <Text className="font-heading text-white text-[26px] leading-[29px] uppercase text-center">See what drove your week</Text>
                <Text className="font-body text-subtle text-[15px] leading-[21px] text-center">Workouts, Bond sessions, your streak and your one focus for next week.</Text>
                <Text className="font-heading-bold text-lime text-[13px] tracking-[2px]">PRO</Text>
              </Surface>
              <PillButton label="See my full week →" onPress={onUpgrade} />
            </> : null}
            <Pressable onPress={() => void saveReport()} disabled={preparingExport} accessibilityRole="button"
              accessibilityLabel={preparingExport ? 'Preparing report' : 'Save report'} accessibilityState={{ disabled: preparingExport, busy: preparingExport }}
              style={{ opacity: 1 }}
              className="min-h-[48px] flex-row items-center justify-center gap-sm rounded-full bg-surface-raised px-lg active:opacity-80">
              <Feather name="download" size={17} color={colors.lime} />
              <Text className="font-heading-bold text-white text-[15px] tracking-[2px] uppercase">{preparingExport ? 'Preparing report…' : 'Save report'}</Text>
              {preparingExport ? <ButtonLoadingLine color={colors.text} /> : null}
            </Pressable>
            {focus ? <View style={{ borderCurve: 'continuous' }} className="rounded-[24px] bg-lime p-[20px] gap-sm">
              <Text className="font-heading-bold text-dark text-[13px] tracking-[2px] uppercase">Your one focus for next week</Text>
              <Text className="font-heading text-dark text-[28px] leading-[31px] uppercase">{focus.title}</Text>
              <Text className="font-body text-dark text-[15px] leading-[21px]">{focus.explanation}</Text>
              <Pressable onPress={() => onFocus(focus.pillar)} accessibilityRole="button" className="mt-sm min-h-[48px] items-center justify-center rounded-full bg-dark px-lg active:opacity-85">
                <Text className="font-heading-bold text-lime text-[15px] tracking-[2px] uppercase">{focus.button}</Text>
              </Pressable>
            </View> : null}
          </>}
        </ScrollView>
      </SafeAreaView>
    </View>
  </Modal>;
}
