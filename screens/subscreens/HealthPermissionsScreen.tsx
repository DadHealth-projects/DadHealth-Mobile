import React, { useCallback, useRef } from 'react';
import { Alert, AppState, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useNavigation, type NavigationProp } from '@react-navigation/native';

import AppTopBar from '../../components/AppTopBar';
import LimeButton from '../../components/LimeButton';
import ScreenHero from '../../components/mockup/ScreenHero';
import { useAuth } from '../../contexts/AuthContext';
import { useAppleHealth } from '../../hooks/useAppleHealth';
import { useHealthConnect } from '../../hooks/useHealthConnect';
import type { AppStackParamList } from '../../navigation/AppNavigator';
import { colors } from '../../theme';

const DATA_TYPES = [
  ['activity', 'Steps', 'Daily step count'],
  ['moon', 'Sleep', 'Recorded sleep duration'],
  ['clock', 'Workouts', 'Recorded exercise duration'],
] as const;

export default function HealthPermissionsScreen() {
  const { user } = useAuth();
  return <HealthPermissionsContent key={user?.id ?? 'guest'} />;
}

function HealthPermissionsContent() {
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  const { user } = useAuth();
  const appleHealth = useAppleHealth(user?.id);
  const healthConnect = useHealthConnect(user?.id);
  const isAndroid = Platform.OS === 'android';
  const health = isAndroid ? healthConnect : appleHealth;
  const providerName = isAndroid ? 'Health Connect' : 'Apple Health';
  const linked = Boolean(health.integration);
  const connected = Boolean(
    health.integration
      && (health.authorization === 'ready' || (isAndroid && health.authorization === 'partial')),
  );
  const partialAccess = isAndroid && health.authorization === 'partial';
  const actionRunning = useRef(false);
  const screenActive = useRef(false);
  const wasFocused = useRef(false);
  useFocusEffect(useCallback(() => {
    screenActive.current = true;
    // Hooks perform the initial read. Recheck permissions after leaving for settings.
    if (wasFocused.current) void health.refresh();
    wasFocused.current = true;
    const app = AppState.addEventListener('change', state => {
      if (state === 'active') void health.refresh();
    });
    return () => {
      screenActive.current = false;
      app.remove();
    };
  }, [health.refresh]));

  const connect = useCallback(async () => {
    if (actionRunning.current) return;
    actionRunning.current = true;
    try {
      const result = await health.connect();
      if (!result && screenActive.current) {
        Alert.alert(
          'Unable to connect',
          'Check your health access and try again.',
          [{ text: 'OK' }],
        );
      } else if (result && !result.syncedAt && screenActive.current) {
        Alert.alert(
          'Unable to finish syncing',
          'Please try syncing again.',
          [{ text: 'OK' }],
        );
      }
    } finally {
      actionRunning.current = false;
    }
  }, [health.connect]);

  const sync = useCallback(async () => {
    if (actionRunning.current) return;
    actionRunning.current = true;
    try {
      const result = await health.sync();
      if ((!result || !result.syncedAt) && screenActive.current) {
        Alert.alert(
          'Unable to sync',
          'Your saved health data is safe. Please try again.',
          [
            { text: 'Close', style: 'cancel' },
            { text: 'Try again', onPress: () => void sync() },
          ],
        );
      }
    } finally {
      actionRunning.current = false;
    }
  }, [health.sync]);

  const disconnect = useCallback(async () => {
    if (actionRunning.current) return;
    actionRunning.current = true;
    try {
      const result = await health.disconnect();
      if (!result && screenActive.current) {
        Alert.alert(
          'Unable to disconnect',
          'Please try again.',
          [{ text: 'OK' }],
        );
      }
    } finally {
      actionRunning.current = false;
    }
  }, [health.disconnect]);

  return (
    <SafeAreaView edges={['top', 'bottom']} className="flex-1 bg-dark">
      <ScrollView showsVerticalScrollIndicator={false} contentContainerClassName="px-lg pt-lg pb-xl gap-lg">
        <AppTopBar
          leftAccessory={(
            <Pressable onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Go back" className="h-[44px] w-[44px] rounded-full border border-border items-center justify-center active:opacity-70">
              <Feather name="chevron-left" size={20} color={colors.text} />
            </Pressable>
          )}
        />

        <ScreenHero headline="Health permissions" />

        <View className="flex-row items-center gap-md border-b border-border pb-lg">
          <View className="h-[48px] w-[48px] rounded-button bg-white/5 items-center justify-center">
            <Feather name="heart" size={25} color={colors.lime} />
          </View>

          <View className="flex-1 gap-xs">
            <Text className="font-heading-bold text-white text-[22px]">
              {providerName}
            </Text>

            {health.loading && !linked && user ? (
              <View className="h-[14px] w-[100px] rounded bg-white/5" />
            ) : (
              <Text className={
                'font-body text-[14px] ' +
                (connected ? 'text-lime' : 'text-muted-text')
              }>
                {!user
                  ? 'Sign in to get started'
                  : partialAccess
                    ? 'Partial access'
                    : connected
                      ? isAndroid ? 'Connected' : 'Linked'
                      : linked
                        ? 'Access needs attention'
                        : 'Not connected'}
              </Text>
            )}
          </View>

          {connected ? (
            <Feather name="check-circle" size={21} color={colors.lime} />
          ) : null}
        </View>

        <View className="gap-xs">
          <Text className="font-heading-bold text-white text-[18px] uppercase mb-xs">
            Health data
          </Text>

          {DATA_TYPES.map(([icon, title, description]) => (
            <View
              key={title}
              className="min-h-[64px] flex-row items-center gap-md border-b border-border py-sm"
            >
              <View className="w-[32px] items-center justify-center">
                <Feather name={icon} size={21} color={colors.lime} />
              </View>

              <View className="flex-1 gap-xs">
                <Text className="font-body-semibold text-white text-[15px]">
                  {title}
                </Text>
                <Text className="font-body text-muted-text text-[13px]">
                  {description}
                </Text>
              </View>
            </View>
          ))}
        </View>

        {!user ? (
          <LimeButton
            label="Log in"
            onPress={() => navigation.navigate('Login')}
          />
        ) : health.loading && !linked ? (
          <View className="h-[48px] rounded-button bg-white/5" />
        ) : (
          <View className="gap-md">
            {linked ? (
              <View className="flex-row items-center justify-between gap-md">
                <Text className="font-body text-muted-text text-[13px]">
                  Last synced
                </Text>
                <Text className="flex-1 font-body text-white text-[13px] text-right">
                  {formatLastSync(health.integration?.last_sync_at ?? null)}
                </Text>
              </View>
            ) : null}

            {partialAccess ? (
              <Text className="font-body text-muted-text text-[13px] leading-[19px]">
                Only permitted health data will sync.
              </Text>
            ) : linked && !connected ? (
              <Text className="font-body text-muted-text text-[13px] leading-[19px]">
                Restore access to resume syncing. Your saved data is kept.
              </Text>
            ) : null}

            {connected ? (
              <LimeButton
                label="Sync Now"
                onPress={() => void sync()}
                loading={health.saving}
                disabled={health.saving}
              />
            ) : (
              <LimeButton
                label={linked ? 'Restore access' : 'Connect'}
                onPress={() => void connect()}
                loading={health.saving}
                disabled={health.saving || health.capability !== 'available'}
              />
            )}

            {!connected && health.capability !== 'available' ? (
              <Text className="font-body text-muted-text text-[13px] leading-[19px]">
                {isAndroid && health.capability === 'provider_update_required'
                  ? 'Update Health Connect to continue.'
                  : providerName + ' is not available on this device.'}
              </Text>
            ) : null}

            {linked ? (
              <View className="gap-xs">
                <Pressable
                  onPress={() => void disconnect()}
                  disabled={health.saving}
                  accessibilityRole="button"
                  accessibilityLabel={'Disconnect ' + providerName}
                  className="w-full min-h-[44px] flex-row items-center justify-center gap-sm pr-[24px] active:opacity-70"
                >
                  <Feather name="log-out" size={18} color="#F87171" />
                  <Text className="font-body-semibold text-red-400 text-[15px]">
                    Disconnect
                  </Text>
                </Pressable>
                <Text className="font-body text-muted-text text-[12px] leading-[18px] text-center">
                  Disconnecting stops future imports. Your saved data is kept.
                </Text>
              </View>
            ) : null}
          </View>
        )}

        <View className="flex-row items-start gap-sm">
          <Feather name="shield" size={16} color={colors.text} />
          <Text className="flex-1 font-body text-muted-text text-[13px] leading-[19px]">
            You control which health data Dad Health can access in your phone's health settings.
          </Text>
        </View>

      </ScrollView>
    </SafeAreaView>
  );
}

function formatLastSync(value: string | null) {
  if (!value) return 'Not yet synced';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Not yet synced';
  return `${date.toLocaleDateString()}, ${date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
}
