import React, { useCallback, useMemo, useRef, useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, Switch, Text, View, useWindowDimensions } from 'react-native';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { Feather } from '@expo/vector-icons';
import { useNavigation, type NavigationProp } from '@react-navigation/native';

import ScreenErrorNotice from '../../components/ScreenErrorNotice';
import ListRow from '../../components/ui/ListRow';
import MessageModal from '../../components/ui/MessageModal';
import SectionLabel from '../../components/ui/SectionLabel';
import StackHeader from '../../components/ui/StackHeader';
import StackScreen from '../../components/ui/StackScreen';
import Surface from '../../components/ui/Surface';
import SwitchRow from '../../components/ui/SwitchRow';
import { useAuth } from '../../contexts/AuthContext';
import { useNetworkStatus } from '../../contexts/NetworkContext';
import { useNotificationSettings, type NotificationType } from '../../hooks/useNotificationSettings';
import type { AppStackParamList } from '../../navigation/AppNavigator';
import { colors } from '../../theme';
import Notice from '../../components/ui/Notice';
import { REMINDER_TIMES, REMINDER_RANGE_MESSAGE, REMINDER_STEP_MESSAGE } from '../../lib/reminderTime';
import { requestPushPermission } from '../../lib/pushNotifications';

const TYPES: Array<{ type: NotificationType; title: string; description: string; linkLabel: string; needsTime?: boolean; timeHint?: string }> = [
  { type: 'morning_checkin', title: 'Daily check-in reminder', description: 'A reminder if you have not checked in today.', linkLabel: 'Daily check-in', needsTime: true, timeHint: 'Reminder time' },
  { type: 'lowest_pillar', title: 'Lowest-pillar suggestion', description: 'A small step for your lowest pillar after your daily check-in.', linkLabel: 'Suggested activity' },
  { type: 'trial_ending', title: 'Trial reminder', description: 'A reminder to review your plan before your trial ends.', linkLabel: 'Your plan' },
  { type: 'bedtime_story', title: 'Bedtime story reminder', description: '30 minutes before your set bedtime - Bedtime in 30 minutes. Story time?', linkLabel: 'Bond', needsTime: true, timeHint: 'Bedtime' },
  { type: 'workout_window', title: 'Workout window', description: 'At your set time - Your workout window is now. 20 minutes is enough.', linkLabel: 'Body', needsTime: true, timeHint: 'Workout time' },
  { type: 'weekly_score', title: 'Weekly report ready', description: 'Your report is available Sunday at 6pm UK time. Alerts arrive outside quiet hours.', linkLabel: 'Weekly report' },
  { type: 'streak_at_risk', title: 'Streak at risk', description: 'The previous 21:00 reminder is paused during quiet hours.', linkLabel: 'Home' },
  { type: 'weekly_challenge', title: 'Weekly challenge', description: 'A new challenge to try each Monday.', linkLabel: 'Home' },
  { type: 'journal_prompt', title: 'Journal prompt', description: 'A little encouragement to reflect on your day.', linkLabel: 'Mind', needsTime: true, timeHint: 'Evening time' },
  { type: 'milestone_anniversary', title: 'Milestone anniversary', description: 'A reminder of a milestone from this day last year.', linkLabel: 'Bond' },
  { type: 'community_like', title: 'Community likes', description: 'When someone likes your community post or comment.', linkLabel: 'Community' },
  { type: 'community_reply', title: 'Community replies', description: 'When someone replies to your community post or comment.', linkLabel: 'Community' },
  { type: 'present_dad_mode_complete', title: 'Present Dad Mode complete', description: 'After you complete a full 60-minute session.', linkLabel: 'Bond' },
];

const DEFAULT_TIMES: Partial<Record<NotificationType, string>> = { morning_checkin: '08:00:00', bedtime_story: '20:00:00', workout_window: '12:00:00', journal_prompt: '20:30:00' };

export default function NotificationSettingsScreen() {
  const { width, fontScale } = useWindowDimensions();
  const stackTimezone = width < 340 || fontScale > 1.3;
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  const { user } = useAuth();
  const { isOffline, showOfflineAction } = useNetworkStatus();
  const settings = useNotificationSettings(user?.id);
  const deviceTimezone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', []);
  const owner = useRef(user?.id); owner.current = user?.id;
  useEffect(() => { setMessage(null); setPickerType(null); }, [user?.id]);
  const [message, setMessage] = useState<string | null>(null);
  const [pickerType, setPickerType] = useState<NotificationType | null>(null);
  const [pickerValue, setPickerValue] = useState(new Date());
  const preferenceFor = useCallback((type: NotificationType) => settings.preferences.find((preference) => preference.notification_type === type), [settings.preferences]);

  const toggleMaster = useCallback(async (enabled: boolean) => {
    if (isOffline) { showOfflineAction('notification_settings'); return; }
    setMessage(null);
    const operationOwner = user?.id;
    let permissionGranted = true;
    let permissionConfigured = true;
    if (enabled) {
      try {
        const permission = await requestPushPermission();
        permissionConfigured = permission.configured;
        permissionGranted = permission.granted;
      } catch {
        permissionConfigured = false;
        permissionGranted = false;
      }
    }
    if (owner.current !== operationOwner) return;
    const updateError = await settings.updateMaster(enabled, deviceTimezone);
    if (owner.current !== operationOwner) return;
    if (updateError) setMessage(updateError);
    else if (!enabled) setMessage('Push notifications disabled.');
    else if (!permissionConfigured) setMessage('Your notification choices were saved, but push alerts are unavailable in this version of Dad Health. Update the app, then try again.');
    else if (!permissionGranted) setMessage('Your notification choices were saved. Allow notifications in your device settings to receive alerts.');
    else setMessage('Push notifications enabled.');
  }, [deviceTimezone, isOffline, settings.updateMaster, showOfflineAction, user?.id]);

  const togglePreference = useCallback(async (type: NotificationType, enabled: boolean) => {
    if (isOffline) { showOfflineAction('notification_settings'); return; }
    setMessage(null);
    const operationOwner = user?.id;
    const existing = preferenceFor(type);
    const definition = TYPES.find((item) => item.type === type);
    const sendTime = enabled && definition?.needsTime && !existing?.send_time ? DEFAULT_TIMES[type] ?? null : existing?.send_time ?? null;
    const updateError = await settings.upsertPreference(type, enabled, sendTime);
    if (owner.current !== operationOwner) return;
    if (updateError) setMessage(updateError);
  }, [isOffline, preferenceFor, settings.upsertPreference, showOfflineAction, user?.id]);

  const openTimePicker = useCallback((type: NotificationType) => {
    const value = timeToDate(preferenceFor(type)?.send_time ?? DEFAULT_TIMES[type] ?? '12:00:00');
    setPickerValue(value);
    setPickerType(type);
  }, [preferenceFor]);

  const saveTime = useCallback(async (type: NotificationType, value: Date) => {
    if (isOffline) { showOfflineAction('notification_settings'); return; }
    setMessage(null);
    const operationOwner = user?.id;
    const updateError = await settings.upsertPreference(type, preferenceFor(type)?.enabled ?? true, dateToPgTime(value));
    if (owner.current !== operationOwner) return;
    if (updateError) setMessage(updateError);
    else if (owner.current === operationOwner) setMessage('Notification time saved.');
  }, [isOffline, preferenceFor, settings.upsertPreference, showOfflineAction, user?.id]);

  const onPickerChange = useCallback((event: DateTimePickerEvent, value?: Date) => {
    if (event.type === 'dismissed') { setPickerType(null); return; }
    if (!value || !pickerType) return;
    setPickerValue(value);
    if (Platform.OS !== 'ios') { const type = pickerType; setPickerType(null); void saveTime(type, value); }
  }, [pickerType, saveTime]);

  const pickerTitle = TYPES.find((definition) => definition.type === pickerType)?.timeHint;

  return (
    <StackScreen header={<StackHeader title="Push notifications" meta="Settings" subtitle="These settings control phone alerts. Your updates remain available in Notifications." onBack={() => navigation.goBack()} />}>
      <ScreenErrorNotice message={settings.error} />

      {!user ? <Surface className="py-xs"><ListRow icon="log-in" title="Log in to edit settings" onPress={() => navigation.navigate('Login')} /></Surface> : settings.loading ? <View accessibilityLabel="Loading notification settings" accessibilityState={{ busy: true }} className="gap-[16px]">{[0,1].map((item) => <View key={item} style={{ borderCurve: 'continuous' }} className="h-[150px] rounded-[24px] bg-surface" />)}</View> : <>
        <Surface className="py-xs">
          <SwitchRow title="Enable push notifications" detail="Required for all notification types." value={settings.masterEnabled} disabled={settings.savingKey !== null} onValueChange={(value) => void toggleMaster(value)} />
          <View className={`min-h-[64px] gap-md border-t border-track py-[12px] ${stackTimezone ? 'items-stretch' : 'flex-row items-center'}`}>
            <View className="gap-[2px]" style={stackTimezone ? undefined : { flex: 1, minWidth: 0 }}><Text className="font-heading text-white text-[20px] leading-[24px] uppercase">Timezone</Text><Text selectable className="font-body text-subtle text-[14px] leading-[19px]">{settings.timezone || 'Not set'}</Text></View>
            <Pressable onPress={() => isOffline ? showOfflineAction('notification_settings') : void settings.saveTimezone(deviceTimezone).then(message => { if (owner.current === user?.id) setMessage(message); })} disabled={settings.savingKey !== null} accessibilityRole="button" accessibilityState={{ disabled: settings.savingKey !== null }} style={{ opacity: settings.savingKey !== null ? 0.55 : 1, width: stackTimezone ? undefined : '46%' }} className="min-h-[44px] justify-center rounded-full bg-surface-raised px-md py-sm active:opacity-75"><Text className="text-center font-heading-bold text-white text-[13px] tracking-[1.5px] uppercase">Use device timezone</Text></Pressable>
          </View>
        </Surface>

        <Surface className="py-sm">
          <SectionLabel>Alerts</SectionLabel>
          {TYPES.filter(definition => definition.type !== 'streak_at_risk').map((definition, index) => {
            const preference = preferenceFor(definition.type);
            const disabled = !settings.masterEnabled || settings.savingKey !== null;
            const enabled = Boolean(preference?.enabled);
          return <View key={definition.type} className={`gap-sm py-[14px] ${index ? 'border-t border-track' : ''}`}><View className="flex-row items-start gap-md"><View className="flex-1 gap-[2px]"><Text className={`font-heading text-[20px] leading-[24px] uppercase ${disabled ? 'text-subtle' : 'text-white'}`}>{definition.title}</Text><Text className="font-body text-subtle text-[14px] leading-[19px]">{definition.description}</Text>{definition.type === 'morning_checkin' && preference?.send_time === '07:30:00' ? <Text className="font-body text-subtle text-[14px] leading-[19px] mt-xs">Your saved 07:30 reminder arrives at 08:00, outside quiet hours. Choose a new time to update your preference.</Text> : null}<Text className="font-heading-bold text-lime text-[12px] tracking-[1.5px] uppercase mt-xs">Opens: {definition.linkLabel}</Text></View><Switch value={enabled} onValueChange={(value) => void togglePreference(definition.type, value)} disabled={disabled} accessibilityLabel={definition.title} trackColor={{ false: colors.track, true: colors.lime }} ios_backgroundColor={colors.track} thumbColor={Platform.OS === 'android' ? (enabled ? colors.dark : colors.textSecondary) : undefined} /></View>{definition.needsTime ? <Pressable onPress={() => openTimePicker(definition.type)} disabled={disabled} accessibilityRole="button" accessibilityLabel={`${definition.timeHint}, ${formatTime(preference?.send_time ?? DEFAULT_TIMES[definition.type] ?? null)}`} accessibilityState={{ disabled }} style={{ borderCurve: 'continuous', opacity: disabled ? 0.55 : 1 }} className="min-h-[48px] flex-row items-center justify-between rounded-[16px] bg-surface-raised px-md active:opacity-75"><Text className="font-body-semibold text-subtle text-[14px]">{definition.timeHint}</Text><View className="flex-row items-center gap-sm"><Text className="font-heading text-white text-[18px]" style={{ fontVariant: ['tabular-nums'] }}>{formatTime(preference?.send_time ?? DEFAULT_TIMES[definition.type] ?? null)}</Text><Feather name="clock" size={16} color={colors.lime} /></View></Pressable> : null}</View>;
          })}
        </Surface>
      </>}

      {pickerType ? <Surface className="gap-sm">{pickerTitle ? <SectionLabel>{pickerTitle}</SectionLabel> : null}
      {pickerType === 'morning_checkin' ? <ScrollView nestedScrollEnabled className="max-h-[240px]">{REMINDER_TIMES.map((time) => {
        return <Pressable key={time} accessibilityRole="button" onPress={() => { setPickerType(null); void saveTime('morning_checkin', timeToDate(time)); }} className="min-h-[48px] justify-center border-b border-track active:opacity-70"><Text className="font-body text-white text-[16px]" style={{ fontVariant: ['tabular-nums'] }}>{time.slice(0, 5)}</Text></Pressable>;
      })}</ScrollView> : <View><DateTimePicker value={pickerValue} mode="time" display={Platform.OS === 'ios' ? 'spinner' : 'default'} themeVariant="dark" onChange={onPickerChange} />{Platform.OS === 'ios' ? <Pressable onPress={() => { const type = pickerType; setPickerType(null); void saveTime(type, pickerValue); }} accessibilityRole="button" className="min-h-[48px] items-center justify-center rounded-full bg-lime active:opacity-85"><Text className="font-heading-bold text-dark text-[15px] tracking-[2px] uppercase">Done</Text></Pressable> : null}</View>}</Surface> : null}
      {!isOffline && message ? (
        message === REMINDER_RANGE_MESSAGE || message === REMINDER_STEP_MESSAGE
          ? <Notice message={message} />
          : <MessageModal title="Notifications" message={message} onDismissed={() => setMessage(null)} />
      ) : null}
    </StackScreen>
  );
}

function timeToDate(value: string) { const match = /^(\d{2}):(\d{2})/.exec(value); const date = new Date(); date.setHours(Number(match?.[1] ?? 12), Number(match?.[2] ?? 0), 0, 0); return date; }
function dateToPgTime(value: Date) { return `${String(value.getHours()).padStart(2, '0')}:${String(value.getMinutes()).padStart(2, '0')}:00`; }
function formatTime(value: string | null) { const match = value ? /^(\d{2}):(\d{2})/.exec(value) : null; return match ? `${match[1]}:${match[2]}` : 'Not set'; }
