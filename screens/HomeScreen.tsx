import React, { useCallback, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, type NavigationProp } from '@react-navigation/native';

import AppTopBar from '../components/AppTopBar';
import TodayScoreRings from '../components/dashboard/TodayScoreRings';
import FadeInView from '../components/FadeInView';
import MoodCheckInRow, { type MoodKey } from '../components/mockup/MoodCheckInRow';
import PublicHomeSkeleton from '../components/skeleton/PublicHomeSkeleton';
import ListRow from '../components/ui/ListRow';
import PillButton from '../components/ui/PillButton';
import SectionLabel from '../components/ui/SectionLabel';
import Surface from '../components/ui/Surface';
import { usePublicHome } from '../hooks/usePublicHome';
import { STATS_EXTENDED, PILLARS, type PillarTab } from '../lib/homeContent';
import type { AppStackParamList } from '../navigation/AppNavigator';
import type { BottomTabsParamList } from '../navigation/BottomTabNavigator';
import { useTabBarClearance } from '../navigation/tabBarLayout';
import { colors } from '../theme';

/** Logged-out pillar rows use the same line icons as the tab bar. */
const PILLAR_ICON: Record<PillarTab, 'wind' | 'activity' | 'heart'> = {
  Mind: 'wind',
  Fit: 'activity',
  Bond: 'heart',
};

type HomeNavigation = NavigationProp<AppStackParamList & BottomTabsParamList>;

/** Logged-out: the rings show tracks only and every score is `—`, never a fabricated 0. */
const EMPTY_SCORE_ITEMS = [
  { label: 'Mind', value: null },
  { label: 'Body', value: null },
  { label: 'Bond', value: null },
];

/**
 * Public Home — a native first screen in the Rings design language. Not a
 * marketing landing page: empty score rings, the check-in chips as a preview
 * and the pillars as tappable rows, so a logged-out dad sees the app the way it works.
 */
export default function HomeScreen() {
  const navigation = useNavigation<HomeNavigation>();
  const { data, refresh } = usePublicHome();
  const bottomClearance = useTabBarClearance();
  const refreshInFlight = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  // Logged-out preview — the row is disabled and leads to sign-in.
  const [moodKey, setMoodKey] = useState<MoodKey>('good');

  const openSignIn = useCallback(() => navigation.navigate('Login'), [navigation]);
  const openTab = useCallback(
    (tab: PillarTab) => navigation.navigate(tab as keyof BottomTabsParamList),
    [navigation],
  );
  const onRefresh = useCallback(async () => {
    if (refreshInFlight.current) return;
    refreshInFlight.current = true;
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      refreshInFlight.current = false;
      setRefreshing(false);
    }
  }, [refresh]);

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.dark }}>
      {refreshing ? (
        <PublicHomeSkeleton />
      ) : (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerClassName="px-[20px] pt-md gap-[16px]"
          contentContainerStyle={{ paddingBottom: bottomClearance }}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.lime} />
          }
        >
        <AppTopBar variant="rings" />

        <FadeInView>
          <View className="gap-sm">
            <SectionLabel>Your weekly score</SectionLabel>
            <Text accessibilityRole="header" className="font-heading text-white text-[36px] leading-[38px] uppercase">
              {"Know exactly\nhow you're doing."}
            </Text>
            <Text className="font-body text-subtle text-[15px] leading-[21px]">
              Mind. Body. Bond. One honest score. Updated every week.
            </Text>
          </View>
        </FadeInView>

        <FadeInView delay={90}>
          <TodayScoreRings score={null} items={EMPTY_SCORE_ITEMS} missingScore="—" />
        </FadeInView>

        <Surface className="gap-md">
          <View className="gap-xs">
            <SectionLabel>Daily check-in</SectionLabel>
            <Text className="font-heading text-white text-[26px] leading-[29px] uppercase">How's your head today?</Text>
          </View>
          <MoodCheckInRow selectedKey={moodKey} onSelect={setMoodKey} disabled lowestLabel="Very low" />
        </Surface>

        <Surface variant="focus" className="gap-sm">
          <View className="flex-row flex-wrap items-baseline gap-x-sm">
            <Text className="font-heading text-lime text-[32px] leading-[36px]">
              {data.dadsCount > 0 ? data.dadsCount.toLocaleString() : 'Join'}
            </Text>
            <Text className="flex-shrink font-heading-bold text-white text-[15px] leading-[20px] uppercase tracking-[1px]">
              {data.dadsCount > 0
                ? `${data.dadsCount === 1 ? 'dad' : 'dads'} already improving`
                : 'the Dad Health community'}
            </Text>
          </View>

          <Text className="font-body text-subtle text-[15px] leading-[21px]">
            Create your free account and receive your first Dad Health Score.
          </Text>

          <View className="pt-sm">
            <PillButton label="Start free" onPress={openSignIn} />
          </View>

          <Pressable
            onPress={openSignIn}
            accessibilityRole="button"
            accessibilityLabel="Sign in to your existing account"
            className="min-h-[44px] self-center justify-center px-md active:opacity-70"
          >
            <Text className="font-heading-bold text-subtle text-[13px] uppercase tracking-[1.5px]">
              Already have an account? Sign in
            </Text>
          </Pressable>
        </Surface>

        <View className="flex-row flex-wrap justify-between gap-y-[10px]">
          {STATS_EXTENDED.map((stat) => (
            <View key={stat.label} style={{ borderCurve: 'continuous' }} className="w-[48.5%] rounded-[20px] bg-surface px-[14px] py-[14px]">
              <Text className="font-heading text-white text-[28px] leading-[31px]">
                {`${stat.value}${stat.sub ? ` ${stat.sub}` : ''}`}
              </Text>
              <Text className="font-body text-subtle text-[13px] leading-[18px] mt-[4px]">
                {stat.label}
              </Text>
            </View>
          ))}
        </View>

        <Surface className="pb-[8px]">
          <SectionLabel>Pillars</SectionLabel>
          {PILLARS.map((pillar, index) => (
            <ListRow
              key={pillar.tag}
              divided={index > 0}
              icon={PILLAR_ICON[pillar.tab]}
              title={pillar.tag}
              detail={pillar.description}
              onPress={() => openTab(pillar.tab)}
              accessibilityLabel={`${pillar.tag} — open`}
            />
          ))}
        </Surface>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
