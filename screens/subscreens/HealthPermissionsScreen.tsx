import React, { useCallback, useRef } from 'react';
import { Alert, AppState, Platform, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useNavigation, type NavigationProp } from '@react-navigation/native';

import ListRow from '../../components/ui/ListRow';
import Notice from '../../components/ui/Notice';
import PillButton from '../../components/ui/PillButton';
import SectionLabel from '../../components/ui/SectionLabel';
import StackHeader from '../../components/ui/StackHeader';
import StackScreen from '../../components/ui/StackScreen';
import Surface from '../../components/ui/Surface';
import { useAuth } from '../../contexts/AuthContext';
import { useAppleHealth } from '../../hooks/useAppleHealth';
import { useHealthConnect } from '../../hooks/useHealthConnect';
import type { AppStackParamList } from '../../navigation/AppNavigator';
import { colors } from '../../theme';

const DATA_TYPES = [
  ['activity', 'Steps', 'Daily step count', 'steps_synced_at'],
  ['moon', 'Sleep', 'Recorded sleep duration', 'sleep_synced_at'],
  ['clock', 'Workouts', 'Recorded exercise duration', 'workouts_synced_at'],
] as const;

export default function HealthPermissionsScreen({
  disconnectOnly = false,
}: { disconnectOnly?: boolean } = {}) {
  const { user } = useAuth();
  return <HealthPermissionsContent key={user?.id ?? 'guest'} disconnectOnly={disconnectOnly} />;
}

function HealthPermissionsContent({ disconnectOnly }: { disconnectOnly: boolean }) {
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
    if (disconnectOnly || actionRunning.current) return;
    actionRunning.current = true;
    try {
      const result = await health.connect();
      if (!result && screenActive.current) {
        Alert.alert(
          'Unable to connect',
          'Check your health access and try again.',
          [{ text: 'OK' }],
        );
      } else if (result && (
        result.weightSyncFailed
        || result.weight?.importFailed
        || result.weight?.exportConflict
        || (!result.syncedAt && !result.weight)
      ) && screenActive.current) {
        Alert.alert(
          'Unable to finish syncing',
          'Please try syncing again.',
          [{ text: 'OK' }],
        );
      }
    } finally {
      actionRunning.current = false;
    }
  }, [health.connect, disconnectOnly]);

  const sync = useCallback(async () => {
    if (disconnectOnly || actionRunning.current) return;
    actionRunning.current = true;
    try {
      const result = await health.sync();
      if ((!result
        || result.weightSyncFailed
        || result.weight?.importFailed
        || result.weight?.exportConflict
        || (!result.syncedAt && !result.weight)
      ) && screenActive.current) {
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
  }, [health.sync, disconnectOnly]);

  const managePermissions = useCallback(async () => {
    if (!isAndroid) {
      Alert.alert(
        'Apple Health permissions',
        'Open the Health app, tap your profile picture, then select Apps and Services > Dad Health to manage your permissions.',
        [{ text: 'OK' }],
      );
      return;
    }

    try {
      await healthConnect.openSettings();
    } catch {
      if (screenActive.current) {
        Alert.alert(
          'Health Connect permissions',
          'Open Health Connect in your phone settings, then select App permissions > Dad Health.',
          [{ text: 'OK' }],
        );
      }
    }
  }, [isAndroid, healthConnect.openSettings]);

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

  if (user && !linked && health.connectionUnavailable) {
    const retry = async () => {
      if (actionRunning.current || health.loading) return;
      actionRunning.current = true;
      try { await health.refresh(); }
      finally { actionRunning.current = false; }
    };
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.dark }} className="px-[20px] pt-sm">
        <StackHeader title="Health permissions" onBack={() => navigation.goBack()} />
        <View className="flex-1 justify-center gap-md">
          <Text accessibilityRole="alert" className="text-center font-body text-subtle text-[16px]">
            We couldn’t confirm your {providerName} connection.
          </Text>
          <PillButton label="Retry" disabled={health.loading} loading={health.loading} onPress={retry} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <StackScreen
      header={<StackHeader title="Health permissions" onBack={() => navigation.goBack()} />}
    >
      {disconnectOnly ? (
        <Surface className="gap-md">
          <Text className="font-heading text-white text-[24px] leading-[27px] uppercase">
            {providerName}
          </Text>

          {health.loading && !linked ? (
            <View accessibilityLabel="Checking connection"
              className="h-[14px] w-[100px] rounded-full bg-surface-raised" />
          ) : health.error ? (
            <>
              <Text accessibilityRole="alert"
                className="font-body text-subtle text-[14px] leading-[20px]">
                We couldn’t confirm your connection. Please try again.
              </Text>
              <PillButton label="Try again" variant="secondary"
                disabled={health.loading || health.saving}
                onPress={() => void health.refresh()} />
            </>
          ) : (
            <Text className="font-body text-subtle text-[14px] leading-[20px]">
              {linked
                ? 'You can disconnect this device without an active membership.'
                : 'No connection found for this account.'}
            </Text>
          )}
        </Surface>
      ) : (
        <>
      <Surface className="gap-md">
        <View className="flex-row items-center gap-md">
          <View className="h-[48px] w-[48px] rounded-full bg-olive-tint items-center justify-center">
            <Feather name="heart" size={22} color={colors.lime} />
          </View>

          <View className="flex-1 gap-[2px]">
            <Text className="font-heading text-white text-[24px] leading-[27px] uppercase">
              {providerName}
            </Text>

            {health.loading && !linked && user ? (
              <View className="h-[14px] w-[100px] rounded-full bg-surface-raised" />
            ) : (
              <Text className={
                'font-body-semibold text-[14px] ' +
                (connected ? 'text-lime' : 'text-subtle')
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

        {!user ? (
          <PillButton
            label="Log in"
            onPress={() => navigation.navigate('Login')}
          />
        ) : health.loading && !linked ? (
          <View className="h-[48px] rounded-full bg-surface-raised" />
        ) : (
          <View className="gap-md">
            {linked ? (
              <View className="flex-row items-center justify-between gap-md border-t border-track pt-md">
                <Text className="font-body text-subtle text-[14px]">
                  Last synced
                </Text>
                <Text selectable className="flex-1 font-body-semibold text-white text-[14px] text-right">
                  {formatLastSync(health.integration?.last_sync_at ?? null)}
                </Text>
              </View>
            ) : null}

            {partialAccess ? (
              <Text className="font-body text-subtle text-[14px] leading-[20px]">
                Only permitted health data will sync.
              </Text>
            ) : linked && !connected ? (
              <Text className="font-body text-subtle text-[14px] leading-[20px]">
                Restore access to resume syncing. Your saved data is kept.
              </Text>
            ) : null}

            {connected ? (
              <PillButton
                label="Sync Now" loadingLabel="Syncing…"
                onPress={() => void sync()}
                loading={health.saving}
                disabled={health.saving}
              />
            ) : (
              <PillButton
                label={linked ? 'Restore access' : 'Connect'} loadingLabel="Connecting…"
                onPress={() => void connect()}
                loading={health.saving}
                disabled={health.saving || health.capability !== 'available'}
              />
            )}

            {linked && health.capability === 'available' ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Manage permissions"
                accessibilityHint={isAndroid
                  ? 'Opens Health Connect settings'
                  : 'Shows how to change Apple Health permissions'}
                onPress={() => void managePermissions()}
                disabled={health.saving}
                className="min-h-[44px] flex-row items-center justify-center gap-[8px]"
              >
                <Text className="font-body-semibold text-lime text-[14px]">
                  Manage permissions
                </Text>
                <Feather
                  name={isAndroid ? 'external-link' : 'info'}
                  size={14}
                  color={colors.lime}
                />
              </Pressable>
            ) : null}

            {!connected && health.capability !== 'available' ? (
              <Text className="font-body text-subtle text-[14px] leading-[20px]">
                {isAndroid && health.capability === 'provider_update_required'
                  ? 'Update Health Connect to continue.'
                  : providerName + ' is not available on this device.'}
              </Text>
            ) : null}
          </View>
        )}
      </Surface>

      <Surface>
        <SectionLabel>Health data</SectionLabel>
        {DATA_TYPES.map(([icon, title, description, timestampKey], index) => (
          <View
            key={title}
            className={`min-h-[64px] flex-row items-center gap-md py-[12px] ${index ? 'border-t border-track' : ''}`}
          >
            <View className="h-[40px] w-[40px] items-center justify-center rounded-full bg-olive-tint">
              <Feather name={icon} size={19} color={colors.lime} />
            </View>
            <View className="flex-1 gap-[2px]">
              <Text className="font-heading text-white text-[20px] leading-[24px] uppercase">
                {title}
              </Text>
              <Text className="font-body text-subtle text-[14px] leading-[19px]">
                {description}
              </Text>
              {user && linked ? (
                <Text className="font-body text-subtle text-[12px] leading-[17px]">
                  {formatLastSync(
                    health.integration?.[timestampKey] ?? null,
                    'No update recorded',
                    'Last updated: '
                  )}
                </Text>
              ) : null}
            </View>
          </View>
        ))}
        <View className="min-h-[64px] flex-row items-center gap-md py-[12px] border-t border-track">
          <View className="h-[40px] w-[40px] items-center justify-center rounded-full bg-olive-tint">
            <Feather name="trending-up" size={19} color={colors.lime} />
          </View>
          <View className="flex-1 gap-[2px]">
            <Text className="font-heading text-white text-[20px] leading-[24px] uppercase">
              Weight
            </Text>
            <Text className="font-body text-subtle text-[14px] leading-[19px]">
              Read weight and sync your manual entries
            </Text>
          </View>
        </View>
      </Surface>
        </>
      )}

      {user && linked ? (
        <Surface className="py-[4px]">
          <ListRow
            tone="destructive"
            icon="log-out"
            title="Disconnect"
            detail="Disconnecting stops future imports and exports. Your saved data is kept."
            onPress={() => void disconnect()}
            disabled={health.saving}
            accessibilityLabel={'Disconnect ' + providerName}
          />
        </Surface>
      ) : null}

      <Notice
        icon="shield"
        message="You control which health data Dad Health can access in your phone's health settings."
      />
    </StackScreen>
  );
}

function formatLastSync(
  value: string | null,
  emptyLabel = 'Not yet synced',
  prefix = ''
) {
  if (!value) return emptyLabel;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return emptyLabel;
  return `${prefix}${date.toLocaleDateString()}, ${date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
}
