import React from 'react';
import { Text, View } from 'react-native';
import type { DashboardData } from '../../hooks/useDashboard';
import { getDashboardScore, getScoreBreakdown } from '../../lib/dashboard.utils';

import type { RingPillar } from '../ui/ScoreRings';
import TodayScoreRings from './TodayScoreRings';

/** Presentation of the section's existing dashboard snapshot; no extra data subscription. */
export default function DashboardSectionHeading({ title, subtitle, data, highlight, signedIn, titleRight, onViewReport }: {
  title: string;
  subtitle: string;
  data: DashboardData | null;
  highlight?: RingPillar;
  signedIn: boolean;
  titleRight?: React.ReactNode;
  onViewReport?: () => void;
}) {
  const raw = { total_score: data?.totalScore ?? null, mind_score: data?.mindScore ?? null,
    body_score: data?.bodyScore ?? null, bond_score: data?.bondScore ?? null };
  const breakdown = getScoreBreakdown(raw, Boolean(data));
  return (
    <View className={signedIn ? 'gap-[10px]' : 'gap-[16px]'}>
      <View className="gap-xs">
        <View className="flex-row flex-wrap items-center justify-between gap-xs">
          <Text accessibilityRole="header" className="font-heading text-white text-[34px] leading-[38px] uppercase">{title}</Text>
          {titleRight}
        </View>
        <Text className="font-body text-subtle text-[14px] leading-[20px]">{subtitle}</Text>
      </View>
      <TodayScoreRings layout={signedIn ? 'section' : 'hero'} highlight={highlight} score={getDashboardScore(raw, signedIn)}
        onViewReport={onViewReport}
        scoreModelVersion={data?.scoreModelVersion} scoreUnavailable={signedIn && (!data || Boolean(data.scoreError))}
        baselineBuilding={Boolean(data && !data.scoreError && !data.baselineAvailable)}
        items={[
          { label: 'Mind', value: breakdown.mind, trend: data?.mindWeekChange },
          { label: 'Body', value: breakdown.body, trend: data?.bodyWeekChange },
          { label: 'Bond', value: breakdown.bond, trend: data?.bondWeekChange },
        ]} />
    </View>
  );
}
