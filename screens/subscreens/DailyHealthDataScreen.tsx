import React from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import AppTopBar from '../../components/AppTopBar';
import SectionHeader from '../../components/dashboard/SectionHeader';
import ScreenHero from '../../components/mockup/ScreenHero';
import DailyHealthBreakdown from '../../components/DailyHealthBreakdown';
import LimeButton from '../../components/LimeButton';
import { useAuth } from '../../contexts/AuthContext';
import { useDailyHealthBreakdown } from '../../hooks/useDailyHealthBreakdown';
import type { AppStackParamList } from '../../navigation/AppNavigator';
import { colors } from '../../theme';

export default function DailyHealthDataScreen() {
  const { user } = useAuth();
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  const healthBreakdown = useDailyHealthBreakdown(user?.id);
  return <SafeAreaView edges={['top', 'bottom']} className="flex-1 bg-dark">
    <ScrollView contentContainerClassName="px-lg pt-lg pb-xl gap-lg"
      refreshControl={user ? <RefreshControl refreshing={healthBreakdown.refreshing}
        onRefresh={() => void healthBreakdown.syncAndRefresh()} tintColor={colors.lime} /> : undefined}>
      <AppTopBar leftAccessory={<Pressable onPress={() => navigation.goBack()}
        accessibilityRole="button" accessibilityLabel="Go back"
        className="h-[48px] w-[48px] rounded-full border border-border items-center justify-center">
        <Feather name="chevron-left" size={20} color={colors.text} />
      </Pressable>} />
      <ScreenHero headline="Daily Health Data" />
      <View className="gap-sm border-b border-border pb-lg">
        <SectionHeader title="Daily steps" />
        {user ? (
          <View className="flex-row items-center justify-between gap-md py-sm">
            <View className="flex-1 gap-xs">
              <Text className="font-heading-bold text-lime text-[32px]">
                {healthBreakdown.rows[0]?.steps == null
                  ? 'Not recorded'
                  : healthBreakdown.rows[0].steps.toLocaleString()}
              </Text>
              <Text className="font-body text-muted-text text-[13px]">
                {healthBreakdown.isOffline
                  ? 'Last available step total'
                  : 'Latest daily step total'}
              </Text>
            </View>
            <Feather name="activity" size={28} color={colors.lime} />
          </View>
        ) : null}
        <LimeButton
          label={user ? 'Log / Edit Steps' : 'Log in to save steps'}
          onPress={() => {
            if (user) navigation.navigate('ManualSteps');
            else navigation.navigate('Login');
          }}
        />
      </View>
      {user ? <DailyHealthBreakdown key={user.id} rows={healthBreakdown.rows}
        loading={healthBreakdown.loading} error={healthBreakdown.error} isOffline={healthBreakdown.isOffline}
        onRetry={() => void healthBreakdown.refresh()} />
        : <LimeButton label="Log in to view your data" onPress={() => navigation.navigate('Login')} />}
    </ScrollView>
  </SafeAreaView>;
}
