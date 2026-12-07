import { FormScrollView as ScrollView, FormKeyboardAvoidingView as KeyboardAvoidingView } from '../../components/FormKeyboard';
import React, { useEffect, useRef, useState } from 'react';
import {
  
  Platform,
  Pressable,
  
  Text,
  TextInput,
  View,
} from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useNavigation, type NavigationProp } from '@react-navigation/native';

import AppTopBar from '../../components/AppTopBar';
import InlineFormError from '../../components/InlineFormError';
import LimeButton from '../../components/LimeButton';
import SkeletonBlock from '../../components/skeleton/SkeletonBlock';
import { useAuth } from '../../contexts/AuthContext';
import { useNetworkStatus } from '../../contexts/NetworkContext';
import { refreshDashboardForUser } from '../../hooks/useDashboard';
import { checkInDate, parseCheckInCalendar } from '../../lib/checkInCalendar';
import {
  dateKeyToPickerDate,
  pickerDateToKey,
  shiftDateKey,
  notifyManualActivityChanged,
} from '../../lib/manualActivities';
import {
  readDailySteps,
  saveManualSteps,
  MAX_MANUAL_STEPS,
} from '../../lib/manualSteps';
import { supabase } from '../../lib/supabase';
import type { AppStackParamList } from '../../navigation/AppNavigator';
import { colors } from '../../theme';

export default function ManualStepsScreen() {
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  const { user } = useAuth();

  return (
    <ManualStepsForm
      key={user?.id ?? 'guest'}
      userId={user?.id}
      navigation={navigation}
    />
  );
}

function ManualStepsForm({
  userId,
  navigation,
}: {
  userId?: string;
  navigation: NavigationProp<AppStackParamList>;
}) {
  const { isOffline } = useNetworkStatus();
  const [today, setToday] = useState<string | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [stepsText, setStepsText] = useState('');
  const [source, setSource] = useState<string | null>(null);
  const [loadedDate, setLoadedDate] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [retry, setRetry] = useState(0);

  const mounted = useRef(false);
  const saveLock = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    let active = true;

    setToday(null);
    setDate(null);
    setLoadedDate(null);
    setLoading(true);
    setError(null);

    if (!userId || isOffline) {
      setLoading(false);
      return () => { active = false; };
    }

    void (async () => {
      try {
        const result = await supabase.rpc('get_scoring_calendar');
        if (result.error) throw result.error;

        const accountDate = checkInDate(
          parseCheckInCalendar(result.data)
        );

        if (!accountDate) throw new Error('calendar_unavailable');
        if (!active) return;

        setToday(accountDate);
        setDate(accountDate);
      } catch {
        if (active) {
          setError('Could not load your account date. Please try again.');
          setLoading(false);
        }
      }
    })();

    return () => { active = false; };
  }, [userId, isOffline, retry]);

  useEffect(() => {
    if (!userId || !date || isOffline) return;

    let active = true;

    setLoading(true);
    setLoadedDate(null);
    setError(null);
    setStepsText('');
    setSource(null);

    void (async () => {
      try {
        const entry = await readDailySteps(userId, date);
        if (!active) return;

        setStepsText(entry ? String(entry.steps) : '');
        setSource(entry?.source ?? null);
        setLoadedDate(date);
      } catch {
        if (active) {
          setError('Could not load your steps. Please try again.');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => { active = false; };
  }, [userId, date, isOffline, retry]);

  const submit = async () => {
    if (
      !userId || !date || isOffline || loading
      || loadedDate !== date || saveLock.current
    ) return;

    const steps = Number(stepsText);

    if (
      !/^\d+$/.test(stepsText)
      || !Number.isInteger(steps)
      || steps < 0
      || steps > MAX_MANUAL_STEPS
    ) {
      setError('Enter a whole number between 0 and 100,000.');
      return;
    }

    saveLock.current = true;
    setSaving(true);
    setError(null);

    try {
      const saved = await saveManualSteps(
        userId, date, steps, new Date().toISOString()
      );

      if (!mounted.current) return;

      if (!saved) {
        setLoadedDate(null);
        setError('A newer correction already exists. Reload before editing.');
        return;
      }

      notifyManualActivityChanged();

      try {
        await refreshDashboardForUser(userId);
      } catch {
        // The saved entry remains valid if dashboard refresh fails.
      }

      if (mounted.current) navigation.goBack();
    } catch {
      if (mounted.current) {
        setError('Could not save your steps. Check your connection and try again.');
      }
    } finally {
      saveLock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const sourceLabel = source === 'manual'
    ? 'Manually entered'
    : source === 'apple_health'
      ? 'Apple Health'
      : source === 'health_connect'
        ? 'Health Connect'
        : source
          ? 'Imported health data'
          : 'No steps recorded';

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-dark">
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        className="flex-1"
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="px-lg pt-lg pb-xl gap-lg"
        >
          <AppTopBar leftAccessory={
            <Pressable
              onPress={() => navigation.goBack()}
              accessibilityRole="button"
              accessibilityLabel="Go back"
              className="h-[44px] w-[44px] rounded-full border border-border items-center justify-center"
            >
              <Feather name="chevron-left" size={20} color={colors.text} />
            </Pressable>
          } />

          <View className="gap-xs">
            <Text className="font-heading text-white text-[34px] uppercase">
              Log steps
            </Text>
            <Text className="font-body text-muted-text text-[14px] leading-[20px]">
              Enter your total steps for the day. This replaces any imported
              step total for that date, rather than adding to it.
            </Text>
          </View>

          {!userId ? (
            <LimeButton
              label="Log in to save steps"
              onPress={() => navigation.navigate('Login')}
            />
          ) : isOffline ? (
            <Text className="font-body text-muted-text text-[14px]">
              Connect to the internet to view or save your steps.
            </Text>
          ) : (
            <>
              {today && date ? (
                <View className="gap-xs">
                  <Text className="font-heading-bold text-lime text-[11px] uppercase tracking-label">
                    Date
                  </Text>
                  <Pressable
                    disabled={saving}
                    onPress={() => setPickerOpen(value => !value)}
                    accessibilityRole="button"
                    accessibilityLabel={`Steps date ${date}`}
                    className="min-h-[48px] flex-row items-center justify-between rounded-button border border-border bg-card px-md"
                  >
                    <Text className="font-body text-white text-[14px]">
                      {date}{date === today ? ' · Today' : ''}
                    </Text>
                    <Feather name="calendar" size={17} color={colors.lime} />
                  </Pressable>

                  {pickerOpen && !saving ? (
                    <DateTimePicker
                      value={dateKeyToPickerDate(date)}
                      mode="date"
                      display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                      themeVariant="dark"
                      minimumDate={dateKeyToPickerDate(shiftDateKey(today, -7))}
                      maximumDate={dateKeyToPickerDate(today)}
                      onChange={(_, selected) => {
                        if (Platform.OS !== 'ios') setPickerOpen(false);
                        if (selected) {
                          const next = pickerDateToKey(selected);
                          if (next !== date) {
                            setLoadedDate(null);
                            setDate(next);
                          }
                        }
                      }}
                    />
                  ) : null}
                </View>
              ) : null}

              {loading ? (
                <View className="gap-xs">
                  <SkeletonBlock width={110} height={12} />
                  <SkeletonBlock height={48} />
                  <SkeletonBlock width={160} height={14} />
                </View>
              ) : date && loadedDate === date ? (
                <View className="gap-xs">
                  <Text className="font-heading-bold text-lime text-[11px] uppercase tracking-label">
                    Daily step total
                  </Text>
                  <TextInput
                    value={stepsText}
                    editable={!saving}
                    onChangeText={setStepsText}
                    keyboardType="number-pad"
                    placeholder="e.g. 8000"
                    placeholderTextColor={colors.mutedText}
                    accessibilityLabel="Daily step total"
                    className="min-h-[48px] rounded-button border border-border bg-card px-md font-body text-white"
                  />
                  <Text className="font-body text-muted-text text-[14px]">
                    Current source: {sourceLabel}
                  </Text>
                </View>
              ) : null}

              <InlineFormError message={error} />

              {!loading && error && loadedDate !== date ? (
                <LimeButton
                  label="Reload steps"
                  onPress={() => setRetry(value => value + 1)}
                />
              ) : null}

              <LimeButton
                label={saving ? 'Saving…' : 'Save steps'}
                disabled={
                  loading || saving || !date || loadedDate !== date
                  || !stepsText.trim()
                }
                onPress={() => void submit()}
              />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
