import MessageModal from '../../components/ui/MessageModal';
import React, { useEffect, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  Text,
  TextInput,
  View,
} from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Feather } from '@expo/vector-icons';
import { useIsFocused, useNavigation, type NavigationProp } from '@react-navigation/native';

import InlineFormError, { type FormMessage } from '../../components/InlineFormError';
import SkeletonBlock from '../../components/skeleton/SkeletonBlock';
import Notice from '../../components/ui/Notice';
import PillButton from '../../components/ui/PillButton';
import SectionLabel from '../../components/ui/SectionLabel';
import StackHeader from '../../components/ui/StackHeader';
import StackScreen from '../../components/ui/StackScreen';
import Surface from '../../components/ui/Surface';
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
  const isFocused = useIsFocused();
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<FormMessage>(null);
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
          setError({ inline: 'Could not load your account date. Please try again.' });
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
          setError({ inline: 'Could not load your steps. Please try again.' });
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
      || loadedDate !== date || confirmed || saveLock.current
    ) return;

    const steps = Number(stepsText);

    if (
      !/^\d+$/.test(stepsText)
      || !Number.isInteger(steps)
      || steps < 0
      || steps > MAX_MANUAL_STEPS
    ) {
      setError({ inline: 'Enter a whole number between 0 and 100,000.' });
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

      setConfirmed(true);
      notifyManualActivityChanged();
      // A dashboard read is independent of the confirmed write.
      void refreshDashboardForUser(userId).catch(() => undefined);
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

  const fieldClass = 'min-h-[52px] rounded-[16px] border border-track bg-surface-raised px-md';

  return (
    <StackScreen
      form
      header={
        <StackHeader
          title="Log steps"
          subtitle="Enter your total steps for the day. This replaces any imported step total for that date, rather than adding to it."
          onBack={() => navigation.goBack()}
        />
      }
    >
      {!userId ? (
        <PillButton
          label="Log in to save steps"
          onPress={() => navigation.navigate('Login')}
        />
      ) : isOffline ? (
        <Notice icon="wifi-off" message="Connect to the internet to view or save your steps." />
      ) : (
        <>
          <Surface className="gap-lg">
            {today && date ? (
              <View className="gap-sm">
                <SectionLabel>Date</SectionLabel>
                <Pressable
                  disabled={saving}
                  onPress={() => setPickerOpen(value => !value)}
                  accessibilityRole="button"
                  accessibilityLabel={`Steps date ${date}`}
                  style={{ borderCurve: 'continuous' }}
                  className={`${fieldClass} flex-row items-center justify-between active:opacity-80`}
                >
                  <Text className="font-body-semibold text-white text-[16px]">
                    {date}{date === today ? ' · Today' : ''}
                  </Text>
                  <Feather name="calendar" size={18} color={colors.lime} />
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
              <View className="gap-sm">
                <SkeletonBlock width={110} height={12} />
                <SkeletonBlock height={52} radius={16} />
                <SkeletonBlock width={160} height={14} />
              </View>
            ) : date && loadedDate === date ? (
              <View className="gap-sm">
                <SectionLabel>Daily step total</SectionLabel>
                <TextInput
                  value={stepsText}
                  editable={!saving}
                  onChangeText={setStepsText}
                  keyboardType="number-pad"
                  placeholder="e.g. 8000"
                  placeholderTextColor={colors.textDisabled}
                  accessibilityLabel="Daily step total"
                  style={{ borderCurve: 'continuous' }}
                  className={`${fieldClass} font-heading text-white text-[24px]`}
                />
                <Text className="font-body text-subtle text-[14px]">
                  Current source: {sourceLabel}
                </Text>
              </View>
            ) : null}
          </Surface>

          <InlineFormError modalTitle="Steps" message={error} />

          {!loading && error && loadedDate !== date ? (
            <PillButton
              variant="secondary"
              label="Reload steps"
              onPress={() => setRetry(value => value + 1)}
            />
          ) : null}

          <PillButton
            label="Save steps"
            loadingLabel="Saving…"
            loading={saving}
            disabled={
              loading || saving || confirmed || !date || loadedDate !== date
              || !stepsText.trim()
            }
            onPress={() => void submit()}
          />
        </>
      )}
      {isFocused && confirmed ? (
        <MessageModal success title="Steps saved" message="Your daily step total has been saved."
          dismissLabel="Done" onDismissed={() => { setConfirmed(false); navigation.goBack(); }} />
      ) : null}
    </StackScreen>
  );
}
