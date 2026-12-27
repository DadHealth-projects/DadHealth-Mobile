import MessageModal from '../../components/ui/MessageModal';
import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  Text,
  TextInput,
  View,
} from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Feather } from '@expo/vector-icons';
import * as Crypto from 'expo-crypto';
import {
  useIsFocused,
  useNavigation,
  type NavigationProp,
} from '@react-navigation/native';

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
import {
  checkInDate,
  parseCheckInCalendar,
  type CheckInCalendar,
} from '../../lib/checkInCalendar';
import {
  dateKeyToPickerDate,
  pickerDateToKey,
  shiftDateKey,
} from '../../lib/manualActivities';
import {
  createWeightLog,
  deleteWeightLog,
  readLatestWeight,
  updateWeightLog,
  weightTimestampForDate,
  type WeightLog,
} from '../../lib/weightLogs';
import { supabase } from '../../lib/supabase';
import { syncAppleWeightAfterWrite } from '../../lib/appleHealth';
import { syncHealthConnectWeightAfterWrite } from '../../lib/healthConnect';
import { markDashboardStale } from '../../lib/dashboardFreshness';
import { notifyHealthDataChanged } from '../../lib/healthDataChanges';
import { readWeightUnit } from '../../lib/weightPreferences';
import {
  formatWeight,
  parseWeightInput,
  weightInputFields,
  type WeightUnit,
} from '../../lib/weightUnits';
import type { AppStackParamList } from '../../navigation/AppNavigator';
import { colors } from '../../theme';

async function syncSavedWeight(userId: string): Promise<boolean> {
  markDashboardStale(userId);
  notifyHealthDataChanged(userId);

  try {
    const result = Platform.OS === 'ios'
      ? await syncAppleWeightAfterWrite(userId)
      : Platform.OS === 'android'
        ? await syncHealthConnectWeightAfterWrite(userId)
        : null;

    return result === null || !result.pending;
  } catch {
    return false;
  }
}

type PendingCreate = {
  id: string;
  weightKg: number;
  date: string;
  loggedAt: string;
};

export default function ManualWeightScreen() {
  const { user } = useAuth();

  return (
    <WeightForm
      key={user?.id ?? 'guest'}
      userId={user?.id}
    />
  );
}

function WeightForm({ userId }: { userId?: string }) {
  const navigation =
    useNavigation<NavigationProp<AppStackParamList>>();
  const { isOffline } = useNetworkStatus();

  const [calendar, setCalendar] =
    useState<CheckInCalendar | null>(null);
  const [latest, setLatest] =
    useState<WeightLog | null>(null);
  const [editing, setEditing] =
    useState<WeightLog | null>(null);
  const [date, setDate] = useState('');
  const [weightText, setWeightText] = useState('');
  const [poundsText, setPoundsText] = useState('');
  const [unit, setUnit] = useState<WeightUnit | null>(null);
  const [loading, setLoading] = useState(true);
  const isFocused = useIsFocused();
  const [receipt, setReceipt] = useState<{ action: 'saved' | 'updated' | 'removed'; synchronized: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<FormMessage>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [retry, setRetry] = useState(0);
  const [needsReload, setNeedsReload] = useState(false);

  const mounted = useRef(false);
  const writeLock = useRef(false);
  const pendingCreate = useRef<PendingCreate | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    let active = true;

    if (!userId || isOffline) {
      setLoading(false);
      return () => { active = false; };
    }

    setLoading(true);

    void (async () => {
      try {
        const [calendarResult, measurement, preference] =
          await Promise.all([
            supabase.rpc('get_scoring_calendar'),
            readLatestWeight(userId),
            readWeightUnit(userId),
          ]);

        if (calendarResult.error) {
          throw calendarResult.error;
        }

        const parsed = parseCheckInCalendar(
          calendarResult.data
        );
        const today = checkInDate(parsed);

        if (!parsed || !today) {
          throw new Error('calendar_unavailable');
        }

        if (!active) return;

        setCalendar(parsed);
        setUnit(current => current ?? preference);
        setLatest(measurement);
        setNeedsReload(false);
        setDate(current => current || today);
        setError(null);
      } catch {
        if (active) {
          setNeedsReload(true);
          setError({ inline: 'Could not load your weight. Please try again.' });
        }
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => { active = false; };
  }, [userId, isOffline, retry]);

  const today = checkInDate(calendar);
  const earliest = today ? shiftDateKey(today, -7) : '';
  const originalDate = editing
    ? checkInDate(calendar, new Date(editing.logged_at))
    : null;

  const ready = !!userId && !!calendar && !!today && !!unit
    && !loading && !saving && !receipt && !isOffline && !needsReload;

  const startEdit = () => {
    if (!ready || latest?.source !== 'manual'
        || pendingCreate.current) return;

    const entryDate = checkInDate(
      calendar, new Date(latest.logged_at)
    );

    if (!entryDate) return;

    if (!unit) return;

    const fields = weightInputFields(latest.weight_kg, unit);

    setEditing(latest);
    setWeightText(fields.weight);
    setPoundsText(fields.pounds);
    setDate(entryDate);
    setPickerOpen(false);
    setError(null);
  };

  const cancelEdit = () => {
    if (writeLock.current) return;

    setEditing(null);
    setWeightText('');
    setPoundsText('');
    setDate(today ?? '');
    setPickerOpen(false);
    setError(null);
  };

  const handleWriteError = (cause: unknown) => {
    const code = (cause as { code?: string } | null)?.code;

    if (cause instanceof Error
        && (cause.message === 'weight_account_changed'
          || cause.message === 'health_sync_stale')) {
      setNeedsReload(true);
      setError('Your session has changed. Reopen weight logging.');
      return;
    }

    if (pendingCreate.current && code === '22023') {
      pendingCreate.current = null;
      setError({ inline: 'This weight entry could not be saved. Check the weight and date.' });
      return;
    }

    if (code === '40001' || code === '22023') {
      setNeedsReload(true);
      setError(
        'Your entry could not be saved. Reload your latest weight before continuing.'
      );
    } else {
      setError(
        'Could not confirm the change. Check your connection and try again.'
      );
    }
  };

  const submit = async () => {
    if (!userId || !ready || !calendar || writeLock.current) return;

    if (!unit) return;

    const originalFields = editing
      ? weightInputFields(editing.weight_kg, unit)
      : null;

    const unchanged = originalFields !== null
      && originalFields.weight === weightText
      && originalFields.pounds === poundsText;

    const weightKg = editing && unchanged
      ? editing.weight_kg
      : parseWeightInput(weightText, poundsText, unit);

    if (weightKg === null) {
      setError({ inline: unit === 'st'
        ? 'Enter whole stones and pounds between 0 and 13.9, with a total greater than zero.'
        : 'Enter a valid weight greater than zero.' });
      return;
    }

    writeLock.current = true;
    setSaving(true);
    setError(null);

    try {
      if (editing) {
        const loggedAt = date === originalDate
          ? editing.logged_at
          : weightTimestampForDate(calendar, date);

        await updateWeightLog(
          userId, editing.id, editing.revision, weightKg, loggedAt
        );
      } else {
        if (!pendingCreate.current) {
          pendingCreate.current = {
            id: Crypto.randomUUID(),
            weightKg,
            date,
            loggedAt: weightTimestampForDate(calendar, date),
          };
        }

        const request = pendingCreate.current;

        await createWeightLog(
          userId, request.id, request.weightKg, request.loggedAt
        );

        pendingCreate.current = null;
      }

      const synchronized = await syncSavedWeight(userId);

      if (mounted.current) {
        if (editing) {
          setEditing(null);
          setWeightText('');
          setPoundsText('');
          setDate(today ?? '');
          setPickerOpen(false);
          setLoading(true);
          setRetry(value => value + 1);
        }
        setReceipt({ action: editing ? 'updated' : 'saved', synchronized });
      }
    } catch (cause) {
      if (mounted.current) handleWriteError(cause);
    } finally {
      writeLock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const remove = async (entry: WeightLog) => {
    if (!mounted.current || !userId || !ready || writeLock.current
        || entry.source !== 'manual'
        || pendingCreate.current) return;

    writeLock.current = true;
    setSaving(true);
    setDeleting(true);
    setError(null);

    try {
      await deleteWeightLog(userId, entry.id, entry.revision);

      const synchronized = await syncSavedWeight(userId);

      if (mounted.current) {
        setLatest(null);
        setLoading(true);
        setRetry(value => value + 1);

        setReceipt({ action: 'removed', synchronized });
      }
    } catch (cause) {
      if (mounted.current) handleWriteError(cause);
    } finally {
      writeLock.current = false;
      if (mounted.current) {
        setSaving(false);
        setDeleting(false);
      }
    }
  };

  const confirmDelete = () => {
    if (!ready || latest?.source !== 'manual'
        || pendingCreate.current) return;

    const entry = latest;

    Alert.alert(
      'Delete weight?',
      'This will remove your latest manual weight entry.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => void remove(entry),
        },
      ]
    );
  };

  const sourceLabel = latest?.source === 'apple_health'
    ? 'Apple Health'
    : latest?.source === 'health_connect'
      ? 'Health Connect'
      : 'Manually entered';

  const fieldClass =
    'min-h-[52px] rounded-[16px] border border-track bg-surface-raised px-md';

  const pending = pendingCreate.current !== null;
  const fieldsDisabled = !ready || pending;

  const content = (
    <>
      {!userId ? (
        <PillButton
          label="Log in to save weight"
          onPress={() => navigation.navigate('Login')}
        />
      ) : (
        <>
          {isOffline ? (
            <Notice
              icon="wifi-off"
              message="Connect to the internet to save your weight."
            />
          ) : null}

          {loading && !calendar ? (
            <SkeletonBlock height={140} radius={16} />
          ) : latest && !editing ? (
            <Surface className="gap-md">
              <SectionLabel>Latest weight</SectionLabel>

              <Text className="font-heading text-white text-[28px]">
                {unit ? formatWeight(latest.weight_kg, unit) : ''}
              </Text>

              <Text className="font-body text-subtle text-[14px]">
                {checkInDate(
                  calendar, new Date(latest.logged_at)
                ) ?? ''}
                {' · '}{sourceLabel}
              </Text>

              {latest.source === 'manual' ? (
                <>
                  <PillButton
                    variant="secondary"
                    label="Edit latest weight"
                    disabled={!ready || pending}
                    onPress={startEdit}
                  />

                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{
                      disabled: !ready || pending,
                      busy: deleting,
                    }}
                    disabled={!ready || pending}
                    onPress={confirmDelete}
                    style={{ opacity: deleting ? 0.5 : 1 }}
                  >
                    <Text className="font-body text-subtle text-center py-sm">
                      Delete latest weight
                    </Text>
                  </Pressable>
                </>
              ) : (
                <Text className="font-body text-subtle text-[14px]">
                  Imported measurements are read-only.
                </Text>
              )}
            </Surface>
          ) : null}

          {calendar && today && date && unit ? (
            <Surface className="gap-lg">
              <View className="gap-sm">
                <SectionLabel>
                  {unit === 'st' ? 'Stone (st)' : `Weight (${unit})`}
                </SectionLabel>

                <TextInput
                  value={weightText}
                  editable={!fieldsDisabled}
                  onChangeText={setWeightText}
                  keyboardType={unit === 'st' ? 'number-pad' : 'decimal-pad'}
                  placeholder={unit === 'st'
                    ? 'e.g. 12'
                    : unit === 'lb' ? 'e.g. 176.4' : 'e.g. 80.5'}
                  placeholderTextColor={colors.textDisabled}
                  accessibilityLabel={unit === 'st'
                    ? 'Stone'
                    : unit === 'lb' ? 'Weight in pounds' : 'Weight in kilograms'}
                  className={`${fieldClass} font-heading text-white text-[24px]`}
                />
              </View>

              {unit === 'st' ? (
                <View className="gap-sm">
                  <SectionLabel>Pounds (lb)</SectionLabel>
                  <TextInput
                    value={poundsText}
                    editable={!fieldsDisabled}
                    onChangeText={setPoundsText}
                    keyboardType="decimal-pad"
                    placeholder="e.g. 8.4"
                    placeholderTextColor={colors.textDisabled}
                    accessibilityLabel="Additional pounds"
                    className={`${fieldClass} font-heading text-white text-[24px]`}
                  />
                </View>
              ) : null}

              <View className="gap-sm">
                <SectionLabel>Date</SectionLabel>

                <Pressable
                  disabled={fieldsDisabled}
                  onPress={() => setPickerOpen(value => !value)}
                  accessibilityRole="button"
                  accessibilityLabel={`Weight date ${date}`}
                  className={`${fieldClass} flex-row items-center justify-between`}
                >
                  <Text className="font-body-semibold text-white text-[16px]">
                    {date}{date === today ? ' · Today' : ''}
                  </Text>
                  <Feather
                    name="calendar"
                    size={18}
                    color={colors.lime}
                  />
                </Pressable>

                {pickerOpen && !fieldsDisabled ? (
                  <DateTimePicker
                    value={dateKeyToPickerDate(
                      date < earliest ? earliest : date
                    )}
                    mode="date"
                    display={Platform.OS === 'ios'
                      ? 'spinner' : 'default'}
                    themeVariant="dark"
                    minimumDate={dateKeyToPickerDate(earliest)}
                    maximumDate={dateKeyToPickerDate(today)}
                    onChange={(_, selected) => {
                      if (Platform.OS !== 'ios') {
                        setPickerOpen(false);
                      }
                      if (selected) {
                        setDate(pickerDateToKey(selected));
                      }
                    }}
                  />
                ) : null}
              </View>
            </Surface>
          ) : null}

          <InlineFormError modalTitle="Weight" message={error} />

          {!loading && !isOffline
            && (!calendar || needsReload) ? (
            <PillButton
              variant="secondary"
              label="Reload weight"
              disabled={saving}
              onPress={() => {
                if (editing) {
                  setEditing(null);
                  setWeightText('');
                  setPoundsText('');
                  setDate(today ?? '');
                }
                setPickerOpen(false);
                setRetry(value => value + 1);
              }}
            />
          ) : null}

          <PillButton
            label={pending
              ? 'Retry save'
              : editing ? 'Save changes' : 'Save weight'}
            loadingLabel="Saving…"
            loading={saving && !deleting}
            disabled={!ready || !weightText.trim() || !date
              || (unit === 'st' && !poundsText.trim())}
            onPress={() => void submit()}
          />

          {editing ? (
            <PillButton
              variant="secondary"
              label="Cancel editing"
              disabled={saving}
              onPress={cancelEdit}
            />
          ) : null}
        </>
      )}
    </>
  );

  return (
    <StackScreen
      form
      header={
        <StackHeader
          title={editing ? 'Edit weight' : 'Log weight'}
          subtitle="Record your weight to follow your progress."
          onBack={() => {
            if (!writeLock.current) navigation.goBack();
          }}
        />
      }
    >
      {content}
      {isFocused && receipt ? (
        <MessageModal success={receipt.synchronized} title={`Weight ${receipt.action}`}
          message={receipt.synchronized
            ? `Your weight entry has been ${receipt.action} in Dad Health.`
            : 'Your change is saved in Dad Health. To finish syncing with your health app, check your permissions and use Sync Now in Health Permissions.'}
          dismissLabel="Done" onDismissed={() => {
            setReceipt(null);
            if (receipt.action === 'saved') navigation.goBack();
          }} />
      ) : null}
    </StackScreen>
  );
}
