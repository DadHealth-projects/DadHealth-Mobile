import { webUrl } from '../../lib/webUrl';
import { FormScrollView as ScrollView } from '../../components/FormKeyboard';
import { useNotificationPresentation } from '../../contexts/NotificationInboxContext';
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Keyboard,
  Pressable,
  Text,
  TextInput,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import {
  useNavigation,
  useRoute,
  type NavigationProp,
  type RouteProp,
} from "@react-navigation/native";
import { Calendar } from "react-native-calendars";
import { SafeAreaView } from "react-native-safe-area-context";

import AppTopBar from "../../components/AppTopBar";
import GlobalErrorToastReporter from "../../components/GlobalErrorToastReporter";
import InlineFormError from "../../components/InlineFormError";
import LimeButton from "../../components/LimeButton";
import MultilineTextInput from "../../components/MultilineTextInput";
import ScreenHero from "../../components/mockup/ScreenHero";
import { useAuth } from "../../contexts/AuthContext";
import { useNetworkStatus } from "../../contexts/NetworkContext";
import {
  INVALID_CO_PARENT_INVITE,
  INVALID_CO_PARENT_INVITE_MESSAGE,
  beginCoParentInviteAttempt,
  blockPendingCoParentInviteForUser,
  clearPendingCoParentInvite,
  finishCoParentInviteAttempt,
  isValidCoParentInviteToken,
  persistPendingCoParentInvite,
} from "../../lib/deepLinks";
import { supabase } from "../../lib/supabase";
import type { AppStackParamList } from "../../navigation/AppNavigator";
import { colors } from "../../theme";

type Schedule = {
  id: string;
  user_id: string;
  custody_dates: string[] | null;
  co_parent_user_id: string | null;
};
type SharedEvent = {
  id: string;
  schedule_id: string;
  event_date: string;
  event_type: "handover" | "school" | "custody";
  notes: string | null;
};
type SharedMilestone = {
  id: string;
  date: string;
  text: string;
  tag: string | null;
};
const WEB_URL = webUrl;

export default function SharedCalendarScreen() {
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  const route = useRoute<RouteProp<AppStackParamList, "SharedCalendar">>();
  const { user, session, onboardingComplete } = useAuth();
  const inviteOwner = useRef(user?.id); inviteOwner.current = user?.id;
  const { isOffline, showOfflineAction } = useNetworkStatus();
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [sharedSchedule, setSharedSchedule] = useState<Schedule | null>(null);
  const [events, setEvents] = useState<SharedEvent[]>([]);
  const [milestones, setMilestones] = useState<SharedMilestone[]>([]);
  const [loading, setLoading] = useState(Boolean(user));
  const [saving, setSaving] = useState(false);
  // Screen load problems go to the bottom snackbar; the custody, co-parent and
  // event forms each own an inline slot beside their own action.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notificationContentOwner, setNotificationContentOwner] = useState<string | null>(null);
  useNotificationPresentation(notificationContentOwner === user?.id && !loading && Boolean(schedule || sharedSchedule) && !loadError && !isOffline, notificationContentOwner === user?.id && !loading && (Boolean(loadError) || (!schedule && !sharedSchedule)), 'calendar');
  const [custodyError, setCustodyError] = useState<string | null>(null);
  const [coParentError, setCoParentError] = useState<string | null>(null);
  const [eventError, setEventError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [eventMessage, setEventMessage] = useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [eventDate, setEventDate] = useState(new Date());
  const [eventType, setEventType] = useState<"handover" | "school">("handover");
  const [eventNotes, setEventNotes] = useState("");
  const [showCustodyCalendar, setShowCustodyCalendar] = useState(false);
  const [showEventCalendar, setShowEventCalendar] = useState(false);

  const load = useCallback(async () => {
    if (!user?.id) {
      setLoading(false);
      return;
    }
    if (isOffline) {
      setLoading(false);
      setLoadError(null);
      return;
    }
    setLoading(true);
    setLoadError(null);
    const [ownedResult, sharedResult] = await Promise.all([
      supabase
        .from("co_parenting_schedules")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle(),
      supabase
        .from("co_parenting_schedules")
        .select("*")
        .eq("co_parent_user_id", user.id)
        .maybeSingle(),
    ]);
    if (ownedResult.error || sharedResult.error) {
      setLoadError(
        "We could not load the co-parenting calendar. Please try again.",
      );
      setNotificationContentOwner(user.id);
      setLoading(false);
      return;
    }
    const owned = ownedResult.data as Schedule | null;
    const shared = sharedResult.data as Schedule | null;
    setSchedule(owned);
    setSharedSchedule(shared);
    const activeSchedule = owned ?? shared;
    if (!activeSchedule) {
      setEvents([]);
      setMilestones([]);
      setNotificationContentOwner(user.id);
      setLoading(false);
      return;
    }
    const queries: PromiseLike<{ data: unknown; error: unknown }>[] = [
      supabase
        .from("co_parenting_events")
        .select("*")
        .eq("schedule_id", activeSchedule.id)
        .order("event_date", { ascending: true }),
    ];
    if (!owned && shared)
      queries.push(
        supabase
          .from("milestones")
          .select("id,date,text,tag")
          .eq("user_id", shared.user_id)
          .gte("date", today())
          .order("date", { ascending: true }),
      );
    const [eventResult, milestoneResult] = await Promise.all(queries);
    if (eventResult.error || milestoneResult?.error)
      setLoadError(
        "We could not load the co-parenting calendar details. Please try again.",
      );
    else {
      setEvents((eventResult.data ?? []) as SharedEvent[]);
      setMilestones((milestoneResult?.data ?? []) as SharedMilestone[]);
    }
    setNotificationContentOwner(user.id);
      setLoading(false);
  }, [isOffline, user?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const acceptInvite = useCallback(
    async (token: string) => {
      if (!session?.access_token || !user?.id || onboardingComplete !== true) return;
      if (!beginCoParentInviteAttempt(token)) return;

      setSaving(true);
      setMessage(null);
      setCoParentError(null);
      let handled = false;
      const expectedOwner = user.id;
      try {
        if (isOffline) {
          return;
        }

        const response = await fetch(`${WEB_URL}/api/co-parenting/accept`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({ token }),
        });

        if (inviteOwner.current !== expectedOwner) return;
        if (response.ok) {
          handled = true;
          await clearPendingCoParentInvite(token, user.id);
          if (inviteOwner.current !== expectedOwner) return;
          setMessage("You're connected to the co-parenting calendar.");
          await load();
          return;
        }

        if (response.status === 400) {
          handled = true;
          await clearPendingCoParentInvite(token, user.id);
          if (inviteOwner.current !== expectedOwner) return;
          setCoParentError(INVALID_CO_PARENT_INVITE_MESSAGE);
          return;
        }

        if (response.status === 403) {
          await blockPendingCoParentInviteForUser(token, user.id);
          if (inviteOwner.current !== expectedOwner) return;
          setCoParentError(
            "This calendar invite was sent to a different account. Sign out, then sign in with the invited email.",
          );
          return;
        }

        if (response.status === 401) {
          setCoParentError(
            "Your sign-in needs to be refreshed before this calendar invite can be accepted. Sign in again and retry.",
          );
          return;
        }

        setCoParentError(
          "We could not accept this calendar invite right now. Check your connection and try again.",
        );
      } catch {
        if (inviteOwner.current !== expectedOwner) return;
        setCoParentError(
          "We could not accept this calendar invite right now. Check your connection and try again.",
        );
      } finally {
        finishCoParentInviteAttempt(token, handled);
        if (inviteOwner.current === expectedOwner) setSaving(false);
      }
    },
    [isOffline, load, onboardingComplete, session?.access_token, user?.id],
  );

  useEffect(() => {
    const token = route.params?.token;
    if (!token) return;

    navigation.setParams({ token: undefined });

    if (
      token === INVALID_CO_PARENT_INVITE
      || !isValidCoParentInviteToken(token)
    ) {
      setCoParentError(INVALID_CO_PARENT_INVITE_MESSAGE);
      return;
    }

    let active = true;
    const expectedOwner = user?.id;
    void (async () => {
      try {
        await persistPendingCoParentInvite(token, user?.id);
      } catch {
        setCoParentError(
          "Dad Health could not keep this calendar invite. Open the invite again after signing in.",
        );
        if (!session?.access_token) return;
      }

      if (!active || inviteOwner.current !== expectedOwner) return;
      if (!session?.access_token) {
        setMessage("Log in with the invited email to accept this calendar.");
        return;
      }

      if (onboardingComplete !== true) return;
      await acceptInvite(token);
    })();
    return () => { active = false; };
  }, [acceptInvite, navigation, onboardingComplete, route.params?.token, session?.access_token]);

  const ensureSchedule = useCallback(async () => {
    if (schedule) return schedule.id;
    if (!user?.id) throw new Error("auth");
    const { data, error: createError } = await supabase
      .from("co_parenting_schedules")
      .insert({ user_id: user.id })
      .select("id")
      .single();
    if (createError) throw createError;
    return data.id as string;
  }, [schedule, user?.id]);

  const toggleCustodyDate = useCallback(
    async (dateString: string) => {
      if (sharedSchedule && !schedule) return;
      if (isOffline) { showOfflineAction("shared_calendar"); return; }
      setSaving(true);
      setMessage(null);
      setCustodyError(null);
      try {
        const current = schedule?.custody_dates ?? [];
        const next = current.includes(dateString)
          ? current.filter((item) => item !== dateString)
          : [...current, dateString].sort();
        if (schedule) {
          const { error: updateError } = await supabase
            .from("co_parenting_schedules")
            .update({ custody_dates: next })
            .eq("id", schedule.id)
            .eq("user_id", user?.id);
          if (updateError) throw updateError;
        } else {
          const { error: insertError } = await supabase
            .from("co_parenting_schedules")
            .insert({ user_id: user?.id, custody_dates: next });
          if (insertError) throw insertError;
        }
        await load();
      } catch {
        setCustodyError("We could not save your custody days. Please try again.");
      } finally {
        setSaving(false);
      }
    },
    [isOffline, load, schedule, sharedSchedule, showOfflineAction, user?.id],
  );

  const addEvent = useCallback(async () => {
    if (!user?.id) return;
    if (isOffline) { showOfflineAction("shared_calendar"); return; }
    setSaving(true);
    setEventMessage(null);
    setEventError(null);
    try {
      const scheduleId = await ensureSchedule();
      const { error: addError } = await supabase
        .from("co_parenting_events")
        .insert({
          schedule_id: scheduleId,
          event_date: localDate(eventDate),
          event_type: eventType,
          notes: eventNotes.trim() || null,
        });
      if (addError) throw addError;
      setEventNotes("");
      setEventMessage("Event added.");
      await load();
    } catch {
      setEventError("We could not add this event. Please try again.");
    } finally {
      setSaving(false);
    }
  }, [ensureSchedule, eventDate, eventNotes, eventType, isOffline, load, showOfflineAction, user?.id]);

  const removeEvent = useCallback(
    (eventId: string) =>
      Alert.alert(
        "Remove event?",
        "This event will be removed from the co-parenting calendar.",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Remove",
            style: "destructive",
            onPress: () =>
              void (async () => {
                if (isOffline) { showOfflineAction("shared_calendar"); return; }
                const { error: removeError } = await supabase
                  .from("co_parenting_events")
                  .delete()
                  .eq("id", eventId);
                if (removeError) setEventError("We could not remove this event. Please try again.");
                else await load();
              })(),
          },
        ],
      ),
    [isOffline, load, showOfflineAction],
  );

  const sendInvite = useCallback(async () => {
    if (!session?.access_token || !inviteEmail.trim()) return;
    if (isOffline) { showOfflineAction("shared_calendar"); return; }
    setSaving(true);
    setMessage(null);
    setCoParentError(null);
    try {
      const response = await fetch(`${WEB_URL}/api/co-parenting/invite`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ email: inviteEmail.trim() }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) throw new Error(body.error ?? "Unable to send invite.");
      setInviteEmail("");
      setMessage("Invite sent.");
      await load();
    } catch {
      setCoParentError(
        "The co-parent invite was not sent. Check the email address, then try again.",
      );
    } finally {
      setSaving(false);
    }
  }, [inviteEmail, isOffline, load, session?.access_token, showOfflineAction]);

  const revoke = useCallback(
    () =>
      Alert.alert(
        "Revoke access?",
        "Your co-parent will immediately lose access to the shared calendar.",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Revoke",
            style: "destructive",
            onPress: () =>
              void (async () => {
                if (!user?.id) return;
                if (isOffline) { showOfflineAction("shared_calendar"); return; }
                setSaving(true);
                const [scheduleResult, profileResult] = await Promise.all([
                  supabase
                    .from("co_parenting_schedules")
                    .update({ co_parent_user_id: null })
                    .eq("user_id", user.id),
                  supabase
                    .from("user_profile")
                    .update({ co_parent_id: null })
                    .eq("user_id", user.id),
                ]);
                setSaving(false);
                if (scheduleResult.error || profileResult.error)
                  setCoParentError("We could not revoke access. Please try again.");
                else {
                  setMessage("Co-parent access revoked.");
                  await load();
                }
              })(),
          },
        ],
      ),
    [isOffline, load, showOfflineAction, user?.id],
  );

  const readOnly = Boolean(sharedSchedule && !schedule);
  const activeSchedule = schedule ?? sharedSchedule;
  const markedDates = useMemo(
    () =>
      Object.fromEntries(
        (activeSchedule?.custody_dates ?? []).map((date) => [
          date,
          {
            selected: true,
            selectedColor: colors.lime,
            selectedTextColor: colors.dark,
          },
        ]),
      ),
    [activeSchedule?.custody_dates],
  );

  return (
    <SafeAreaView edges={["top"]} className="flex-1 bg-dark">
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets
        contentContainerClassName="px-lg pt-lg pb-xl gap-xl"
      >
        <AppTopBar
          leftAccessory={
            <Pressable
              onPress={() => navigation.goBack()}
              className="h-[44px] w-[44px] rounded-full border border-track bg-surface-raised items-center justify-center"
              accessibilityLabel="Go back"
            >
              <Feather name="chevron-left" size={20} color={colors.text} />
            </Pressable>
          }
        />
        <ScreenHero
          eyebrow="Co-parenting calendar"
          headline={"Parenting,\ntogether"}
          sub={
            readOnly
              ? "Your read-only view of custody days and shared events."
              : "Mark custody days and keep handovers and school events in one place."
          }
        />
        <GlobalErrorToastReporter message={loadError} />
        {!user ? (
          <LimeButton
            label="Log in to continue"
            onPress={() => navigation.navigate("Login")}
          />
        ) : loading ? (
          <View className="h-[360px] bg-white/5 rounded-button" />
        ) : (
          <View style={{ gap: 24 }}>
            {message ? (
              <Text
                accessibilityRole="alert"
                className="font-body text-tertiary-text text-[14px]" style={{ lineHeight: 22 }}
              >
                {message}
              </Text>
            ) : null}
            <Text className="font-body text-muted-text text-[14px]" style={{ lineHeight: 22 }}>
              {readOnly
                ? "Mood, journal, score and community activity are never shared."
                : "A co-parent receives read-only access. Your mood, sleep, journal, Dad Score and community activity stay private."}
            </Text>
            <View style={{ gap: 14 }}>
              <Pressable
                onPress={() => setShowCustodyCalendar((visible) => !visible)}
                accessibilityRole="button"
                accessibilityState={{ expanded: showCustodyCalendar }}
                accessibilityLabel={
                  showCustodyCalendar
                    ? "Close custody calendar"
                    : "Open custody calendar"
                }
                className="flex-row items-center justify-between rounded-[20px] bg-surface" style={{ minHeight: 72, paddingHorizontal: 16, paddingVertical: 14, gap: 12 }}
              >
                <View>
                  <Text className="font-heading-bold text-white uppercase" style={{ fontSize: 14, lineHeight: 20 }}>
                    Custody dates
                  </Text>
                  <Text className="font-body text-tertiary-text" style={{ fontSize: 12, lineHeight: 18, marginTop: 6 }}>
                    {activeSchedule?.custody_dates?.length ?? 0} selected
                  </Text>
                </View>
                <Feather name="calendar" size={18} color={colors.lime} />
              </Pressable>
              {showCustodyCalendar ? (
                <Calendar style={{ borderRadius: 16, overflow: "hidden" }}
                  current={today()}
                  markedDates={markedDates}
                  onDayPress={(day) => void toggleCustodyDate(day.dateString)}
                  disableAllTouchEventsForDisabledDays
                  theme={{
                    calendarBackground: colors.card,
                    monthTextColor: colors.text,
                    dayTextColor: colors.text,
                    textDisabledColor: colors.tertiaryText,
                    arrowColor: colors.lime,
                    todayTextColor: colors.lime,
                    selectedDayTextColor: colors.dark,
                    textMonthFontFamily: "BarlowCondensed-Bold",
                    textDayFontFamily: "Barlow-Regular",
                  }}
                />
              ) : null}
              <InlineFormError message={isOffline ? null : custodyError} />
            </View>
            {saving ? <View className="h-[2px] bg-lime" /> : null}
            {!readOnly ? (
              <>
                <View style={{ gap: 14 }}>
                  <Text className="font-heading-bold text-lime uppercase" style={{ fontSize: 13, lineHeight: 20, letterSpacing: 1.5, marginBottom: 4 }}>
                    Co-parent
                  </Text>
                  {schedule?.co_parent_user_id ? (
                    <View className="rounded-[20px] bg-surface" style={{ padding: 16, gap: 12 }}>
                      <Text className="font-body text-tertiary-text text-[14px]" style={{ lineHeight: 22 }}>
                        A co-parent is connected with read-only access.
                      </Text>
                      <Pressable onPress={revoke}>
                        <Text className="font-heading-bold text-red-300 uppercase" style={{ fontSize: 12, lineHeight: 18 }}>
                          Revoke access
                        </Text>
                      </Pressable>
                    </View>
                  ) : (
                    <View className="rounded-[20px] bg-surface" style={{ padding: 16, gap: 12 }}>
                      <TextInput
                        value={inviteEmail}
                        onChangeText={(value) => {
                          setInviteEmail(value);
                          setCoParentError(null);
                        }}
                        autoCapitalize="none"
                        keyboardType="email-address"
                        returnKeyType="done"
                        onSubmitEditing={() => Keyboard.dismiss()}
                        placeholder="co-parent@example.com"
                        placeholderTextColor={colors.tertiaryText}
                        className="min-h-[48px] rounded-[16px] border border-track bg-surface-raised px-[14px] font-body text-white"
                      />
                      <LimeButton
                        label="Send invite"
                        onPress={() => void sendInvite()}
                        loading={saving}
                        disabled={!inviteEmail.trim()}
                      />
                    </View>
                  )}
                  <InlineFormError message={isOffline ? null : coParentError} />
                </View>
                <View style={{ gap: 14 }}>
                  <Text className="font-heading-bold text-lime uppercase" style={{ fontSize: 13, lineHeight: 20, letterSpacing: 1.5, marginBottom: 4 }}>
                    Handover & school events
                  </Text>
                  <Pressable
                    onPress={() => setShowEventCalendar((visible) => !visible)}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: showEventCalendar }}
                    accessibilityLabel={
                      showEventCalendar
                        ? "Close event calendar"
                        : "Open event calendar"
                    }
                    className="flex-row items-center justify-between rounded-[20px] bg-surface" style={{ minHeight: 72, paddingHorizontal: 16, paddingVertical: 14, gap: 12 }}
                  >
                    <View>
                      <Text className="font-heading-bold text-white uppercase" style={{ fontSize: 14, lineHeight: 20 }}>
                        Event date
                      </Text>
                      <Text className="font-body text-tertiary-text" style={{ fontSize: 12, lineHeight: 18, marginTop: 6 }}>
                        {eventDate.toLocaleDateString("en-GB")}
                      </Text>
                    </View>
                    <Feather name="calendar" size={18} color={colors.lime} />
                  </Pressable>
                  {showEventCalendar ? (
                    <Calendar style={{ borderRadius: 16, overflow: "hidden" }}
                      current={localDate(eventDate)}
                      markedDates={{
                        [localDate(eventDate)]: {
                          selected: true,
                          selectedColor: colors.lime,
                          selectedTextColor: colors.dark,
                        },
                      }}
                      onDayPress={(day) => {
                        setEventDate(new Date(`${day.dateString}T12:00:00`));
                        setShowEventCalendar(false);
                      }}
                      theme={{
                        calendarBackground: colors.card,
                        monthTextColor: colors.text,
                        dayTextColor: colors.text,
                        textDisabledColor: colors.tertiaryText,
                        arrowColor: colors.lime,
                        todayTextColor: colors.lime,
                        selectedDayTextColor: colors.dark,
                        textMonthFontFamily: "BarlowCondensed-Bold",
                        textDayFontFamily: "Barlow-Regular",
                      }}
                    />
                  ) : null}
                  <View className="flex-row" style={{ gap: 10 }}>
                    <TypeOption
                      label="Handover"
                      selected={eventType === "handover"}
                      onPress={() => { setEventType("handover"); setEventError(null); }}
                    />
                    <TypeOption
                      label="School event"
                      selected={eventType === "school"}
                      onPress={() => { setEventType("school"); setEventError(null); }}
                    />
                  </View>
                  <MultilineTextInput
                    value={eventNotes}
                    onChangeText={(value) => {
                      setEventNotes(value);
                      setEventError(null);
                    }}
                    placeholder="Notes visible to both parents"
                    placeholderTextColor={colors.tertiaryText}
                    className="min-h-[100px] rounded-[16px] border border-track bg-surface-raised font-body text-white" style={{ padding: 16, fontSize: 14, lineHeight: 22 }}
                  />
                  <InlineFormError message={isOffline ? null : eventError} />
                  <LimeButton
                    label="Add event"
                    onPress={() => void addEvent()}
                    loading={saving}
                  />
                  {eventMessage ? (
                    <Text
                      accessibilityRole="alert"
                      className="font-body text-tertiary-text text-[14px]" style={{ lineHeight: 22 }}
                    >
                      {eventMessage}
                    </Text>
                  ) : null}
                </View>
              </>
            ) : null}
            <View style={{ gap: 14 }}>
              <Text className="font-heading-bold text-lime uppercase" style={{ fontSize: 13, lineHeight: 20, letterSpacing: 1.5, marginBottom: 4 }}>
                Handover & school events
              </Text>
              {events.length === 0 ? (
                <Text className="font-body text-muted-text">
                  No events yet.
                </Text>
              ) : (
                events.map((event) => (
                  <View
                    key={event.id}
                    className="flex-row items-start rounded-[20px] bg-surface" style={{ padding: 16, gap: 12 }}
                  >
                    <View className="rounded-[10px] bg-lime px-[10px] py-[8px] self-start">
                      <Text className="font-heading-bold text-dark uppercase" style={{ fontSize: 11, lineHeight: 16 }}>
                        {shortDate(event.event_date)}
                      </Text>
                    </View>
                    <View className="flex-1" style={{ gap: 6, minWidth: 0 }}>
                      <Text className="font-heading-bold text-white uppercase" style={{ fontSize: 14, lineHeight: 20 }}>
                        {event.event_type}
                      </Text>
                      {event.notes ? (
                        <Text className="font-body text-tertiary-text" style={{ fontSize: 14, lineHeight: 22, marginTop: 6 }}>
                          {event.notes}
                        </Text>
                      ) : null}
                    </View>
                    {!readOnly ? (
                      <Pressable
                        onPress={() => removeEvent(event.id)}
                        accessibilityLabel="Remove event"
                      >
                        <Feather name="trash-2" size={17} color="#FCA5A5" />
                      </Pressable>
                    ) : null}
                  </View>
                ))
              )}
            </View>
            {readOnly ? (
              <View style={{ gap: 14 }}>
                <Text className="font-heading-bold text-lime uppercase" style={{ fontSize: 13, lineHeight: 20, letterSpacing: 1.5, marginBottom: 4 }}>
                  Upcoming milestones
                </Text>
                {milestones.length === 0 ? (
                  <Text className="font-body text-muted-text">
                    No upcoming milestones.
                  </Text>
                ) : (
                  milestones.map((milestone) => (
                    <View
                      key={milestone.id}
                      className="rounded-[20px] bg-surface" style={{ padding: 16, gap: 8 }}
                    >
                      <Text className="font-heading-bold text-white uppercase" style={{ fontSize: 14, lineHeight: 20 }}>
                        {shortDate(milestone.date)} · {milestone.tag}
                      </Text>
                      <Text className="font-body text-tertiary-text" style={{ fontSize: 14, lineHeight: 22, marginTop: 6 }}>
                        {milestone.text}
                      </Text>
                    </View>
                  ))
                )}
              </View>
            ) : null}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function TypeOption({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      className={`flex-1 min-h-[44px] items-center justify-center rounded-full border px-[10px] ${selected ? "bg-lime border-lime" : "bg-surface-raised border-track"}`}
    >
      <Text
        className={`font-heading-bold text-[13px] text-center uppercase ${selected ? "text-dark" : "text-subtle"}`}
      >
        {label}
      </Text>
    </Pressable>
  );
}
function today() {
  const date = new Date();
  return localDate(date);
}
function localDate(date: Date) {
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}
function shortDate(value: string) {
  return new Date(`${value}T12:00:00`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  });
}
