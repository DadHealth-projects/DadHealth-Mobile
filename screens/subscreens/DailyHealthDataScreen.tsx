import React from 'react';
import { RefreshControl, Text, View } from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import DailyHealthBreakdown, { dayLabel, formatSleepDuration, sourceLabel } from '../../components/DailyHealthBreakdown';
import PillButton from '../../components/ui/PillButton';
import InlineFormError from '../../components/InlineFormError';
import StackHeader from '../../components/ui/StackHeader';
import StackScreen from '../../components/ui/StackScreen';
import Surface from '../../components/ui/Surface';
import { useAuth } from '../../contexts/AuthContext';
import { useDailyHealthBreakdown } from '../../hooks/useDailyHealthBreakdown';
import type { DailyHealthBreakdown as DailyRow } from '../../lib/dailyHealthBreakdown';
import type { AppStackParamList } from '../../navigation/AppNavigator';
import { colors } from '../../theme';
import { useWeightSummary } from '../../hooks/useWeightSummary';

const NATIVE_SOURCES = ['apple_health', 'health_connect'];
const BAR_HEIGHT = 56;

type Metric = {
  key: 'sleep' | 'steps' | 'exercise';
  label: string;
  icon: React.ReactNode;
  /** Genuine value for one day; null means not recorded (never coerced to 0). */
  read: (row: DailyRow) => number | null;
  format: (row: DailyRow) => string;
};

const METRICS: Metric[] = [
  {
    key: 'steps', label: 'Steps', icon: <MaterialCommunityIcons name="shoe-print" size={20} color={colors.lime} />,
    read: row => row.steps, format: row => (row.steps == null ? '—' : row.steps.toLocaleString()),
  },
  {
    key: 'exercise', label: 'Exercise', icon: <Feather name="activity" size={20} color={colors.lime} />,
    read: row => row.effective_minutes, format: row => `${row.effective_minutes} min`,
  },
  {
    key: 'sleep', label: 'Sleep', icon: <Feather name="moon" size={20} color={colors.lime} />,
    read: row => row.sleep_hours, format: row => formatSleepDuration(row.sleep_hours),
  },
];

/** Seven-day strip from the real rows, oldest to newest; the newest day is lime. */
function WeekBars({ rows, metric }: { rows: DailyRow[]; metric: Metric }) {
  const days = [...rows].slice(0, 7).reverse();
  const max = Math.max(0, ...days.map(row => metric.read(row) ?? 0));
  return (
    <View
      accessible
      accessibilityLabel={`${metric.label}, last ${days.length} days: ${days.map(row => `${dayLabel(row.activity_date, true)} ${metric.read(row) == null ? 'not recorded' : metric.format(row)}`).join(', ')}`}
      className="flex-row items-end gap-[8px]"
      style={{ height: BAR_HEIGHT }}
    >
      {days.map((row, index) => {
        const value = metric.read(row);
        const latest = index === days.length - 1;
        const height = value == null || max === 0 ? 4 : Math.max(10, Math.round((value / max) * BAR_HEIGHT));
        return (
          <View
            key={row.activity_date}
            style={{ height, borderCurve: 'continuous' }}
            className={`flex-1 rounded-[8px] ${value == null ? 'bg-track' : latest ? 'bg-lime' : 'bg-olive-tint'}`}
          />
        );
      })}
    </View>
  );
}

function WeightCard({ userId }: { userId: string }) {
  const summary = useWeightSummary(userId);
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();

  return (
    <Surface className="gap-md">
      <View className="flex-row items-center gap-sm">
        <MaterialCommunityIcons
          name="scale-bathroom"
          size={20}
          color={colors.lime}
        />
        <Text className="flex-1 font-heading-bold text-white text-[15px] tracking-[2px] uppercase">
          Weight
        </Text>
      </View>

      {summary.weightDisplay != null ? (
        <View className="flex-row flex-wrap items-baseline gap-x-md">
          <Text selectable className="font-heading text-white text-[44px] leading-[48px]">
            {summary.weightDisplay}
          </Text>
        </View>
      ) : null}

      {summary.latest ? (
        <Text className="font-body text-subtle text-[15px]">
          {sourceLabel(summary.latest.source)}
        </Text>
      ) : summary.known ? (
        <Text className="font-body text-subtle text-[15px]">
          Not recorded
        </Text>
      ) : summary.unavailable ? (
        <Text className="font-body text-subtle text-[15px]">
          Unavailable
        </Text>
      ) : null}

      <PillButton
        variant="secondary"
        label="Log / Edit Weight"
        onPress={() => navigation.navigate('ManualWeight')}
      />
    </Surface>
  );
}

export default function DailyHealthDataScreen() {
  const { user } = useAuth();
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  const healthBreakdown = useDailyHealthBreakdown(user?.id);
  const latest = healthBreakdown.rows[0];
  const nativeSource = latest
    ? [latest.sleep_source, latest.steps_source, latest.imported_source].find(source => source && NATIVE_SOURCES.includes(source))
    : undefined;

  return (
    <StackScreen
      refreshControl={user ? <RefreshControl refreshing={healthBreakdown.refreshing}
        onRefresh={() => void healthBreakdown.syncAndRefresh()} tintColor={colors.lime} /> : undefined}
      header={
        <StackHeader
          title="What's feeding your score"
          meta={nativeSource ? sourceLabel(nativeSource) : undefined}
          onBack={() => navigation.goBack()}
        />
      }
    >
      {user ? <InlineFormError modalTitle="Health sync" message={healthBreakdown.syncError} /> : null}

      {user && latest ? METRICS.map(metric => (
        <React.Fragment key={metric.key}>
        <Surface className="gap-md">
          <View className="flex-row items-center gap-sm">
            {metric.icon}
            <Text className="flex-1 font-heading-bold text-white text-[15px] tracking-[2px] uppercase">{metric.label}</Text>
            <Text className="font-body text-subtle text-[14px]">Feeds Body</Text>
          </View>
          <View className="flex-row flex-wrap items-baseline gap-x-md">
            <Text selectable className="font-heading text-white text-[44px] leading-[48px]">
              {metric.read(latest) == null ? '—' : metric.format(latest)}
            </Text>
            <Text className="font-body text-subtle text-[15px]">
              {metric.read(latest) == null ? `Not recorded · ${dayLabel(latest.activity_date, true)}` : dayLabel(latest.activity_date, true)}
            </Text>
          </View>
          <WeekBars rows={healthBreakdown.rows} metric={metric} />
          {metric.key === 'steps' ? (
            <PillButton
              variant="secondary"
              label="Log / Edit Steps"
              onPress={() => navigation.navigate('ManualSteps')}
            />
          ) : null}
        </Surface>
        {metric.key === 'steps' ? (
          <WeightCard key={user.id} userId={user.id} />
        ) : null}
        </React.Fragment>
      )) : null}

      {user ? (
        <>
          {!latest ? (
            <PillButton
              variant="secondary"
              label="Log / Edit Steps"
              onPress={() => navigation.navigate('ManualSteps')}
            />
          ) : null}
          {!latest ? (
            <WeightCard key={user.id} userId={user.id} />
          ) : null}
          <DailyHealthBreakdown key={user.id} rows={healthBreakdown.rows}
            loading={healthBreakdown.loading}
            error={healthBreakdown.error}
            isOffline={healthBreakdown.isOffline}
            onImportedWorkoutsPress={() => navigation.navigate('ImportedWorkouts')} />
        </>
      ) : (
        <PillButton label="Log in to view your data" onPress={() => navigation.navigate('Login')} />
      )}

      <View style={{ borderCurve: 'continuous', padding: 20, rowGap: 8 }} className="rounded-[24px] bg-surface border border-track">
        <Text className="font-heading-bold text-white text-[15px] tracking-[2px] uppercase">Your check-ins</Text>
        <Text className="font-body text-subtle text-[15px] leading-[21px]">
          Your Mind, Body and Bond answers count towards your score too.
        </Text>
      </View>
    </StackScreen>
  );
}
