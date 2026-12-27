import MessageModal from '../ui/MessageModal';
import PillButton from '../ui/PillButton';
import { FormScrollView as ScrollView, FormKeyboardAvoidingView as KeyboardAvoidingView } from '../FormKeyboard';
import { useMindResetSession } from '../../hooks/useMindResetSession';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, Linking, Modal, Platform, Pressable, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { RecordingPresets, requestRecordingPermissionsAsync, useAudioRecorder } from 'expo-audio';
import { acquireAudio, getAudioOwner } from '../../lib/audioOwnership';
import * as FileSystem from 'expo-file-system/legacy';

import AppTopBar from '../AppTopBar';
import InlineFormError from '../InlineFormError';
import LimeButton from '../LimeButton';
import MultilineTextInput from '../MultilineTextInput';
import { useAuth } from '../../contexts/AuthContext';
import { useJournalEntries } from '../../hooks/useJournalEntries';
import { TEXT_A_MATE_DRAFT } from '../../lib/mindExperienceContent';
import { RESET_STEPS } from '../../lib/mindReset';
import { colors } from '../../theme';

type TimedQuickFix = 'voice' | 'brain-dump' | 'body-reset';
type QuickFix = TimedQuickFix | 'text-mate';
type SessionState = 'ready' | 'running' | 'complete';

const QUICK_FIXES: Array<{ key: QuickFix; icon: keyof typeof Feather.glyphMap; title: string; detail: string }> = [
  { key: 'voice', icon: 'mic', title: 'Voice note', detail: 'Say what is on your mind · up to 1 minute' },
  { key: 'brain-dump', icon: 'edit-3', title: 'Brain dump', detail: 'Write freely for 1 minute' },
  { key: 'text-mate', icon: 'message-circle', title: 'Text a mate', detail: 'Open a message draft to someone you trust' },
  { key: 'body-reset', icon: 'wind', title: 'Shoulders / jaw reset', detail: 'Release tension for 30 seconds' },
];

const RECORDING_OPTIONS = { ...RecordingPresets.LOW_QUALITY, directory: 'cache' as const };

export default function MindQuickFixes({ rings = false, onRequireSignIn }: {
  rings?: boolean;
  onRequireSignIn?: () => void;
}) {
  const { user } = useAuth();
  const [selected, setSelected] = useState<TimedQuickFix | null>(null);
  useEffect(() => {
    setSelected(null);
  }, [user?.id]);

  const openFix = useCallback(async (key: QuickFix) => {
    if (!user?.id || onRequireSignIn) {
      onRequireSignIn?.();
      return;
    }
    if (key === 'text-mate') {
      const body = encodeURIComponent(TEXT_A_MATE_DRAFT);
      const url = `sms:${Platform.OS === 'ios' ? '&' : '?'}body=${body}`;
      try {
        await Linking.openURL(url);
      } catch {
        Alert.alert('Messaging unavailable', 'This device cannot open a text message.');
      }
      return;
    }
    setSelected(key);
  }, [user?.id, onRequireSignIn]);

  return (
    <View className={rings ? 'gap-sm rounded-[24px] bg-surface p-[20px]' : 'gap-sm'}>
      <View className="gap-xs">
        <Text className="font-heading-bold text-lime text-[11px] tracking-label uppercase">Four quick fixes</Text>
        <Text className="font-body text-muted-text text-[14px] leading-[18px]">Small ways to make room for what you need.</Text>
      </View>
      <View className="gap-sm">
        {QUICK_FIXES.map((item) => (
          <Pressable key={item.key} onPress={() => void openFix(item.key)} accessibilityRole="button" accessibilityLabel={`${item.title}. ${item.detail}`} className={rings ? 'min-h-[68px] flex-row items-center gap-md border-t border-track py-[12px] active:opacity-75' : 'min-h-[68px] flex-row items-center gap-md rounded-button border border-border bg-card px-md py-sm active:opacity-75'}>
            <View className="h-[38px] w-[38px] rounded-full bg-lime items-center justify-center">
              <Feather name={item.icon} size={18} color={colors.dark} />
            </View>
            <View className="flex-1">
              <Text className="font-heading-bold text-white text-[14px] uppercase">{item.title}</Text>
              <Text className="font-body text-muted-text text-[14px] leading-[20px] mt-[2px]">{item.detail}</Text>
            </View>
            <Feather name="chevron-right" size={18} color={colors.lime} />
          </Pressable>
        ))}
      </View>
      {user?.id && !onRequireSignIn && selected ? <QuickFixSession rings={rings} key={selected} kind={selected} onClose={() => setSelected(null)} /> : null}
    </View>
  );
}

function QuickFixSession({ kind, onClose, rings = false }: { kind: TimedQuickFix; onClose: () => void; rings?: boolean }) {
  const Button = rings ? PillButton : LimeButton;
  const resetSession = useMindResetSession();
  const { user } = useAuth();
  const journal = useJournalEntries(user?.id);
  const [state, setState] = useState<SessionState>('ready');
  const [secondsLeft, setSecondsLeft] = useState(kind === 'body-reset' ? 30 : 60);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const recorder = useAudioRecorder(RECORDING_OPTIONS, (status) => {
    if (status.hasError || status.mediaServicesDidReset) {
      setError('Recording was interrupted. The temporary audio will be deleted.');
      setState('complete');
    }
  });
  const recorderUri = useRef<string | null>(null);
  const voiceCleanupStarted = useRef(false);
  const journalSaveInFlight = useRef(false);
  const releaseAudio = useRef<(() => Promise<void>) | null>(null);
  const voiceEpoch = useRef(0);
  const voiceStarting = useRef(false);
  const voicePrepare = useRef<Promise<void> | null>(null);

  const deleteRecording = useCallback(async (stopFirst: boolean) => {
    if (voiceCleanupStarted.current) return;
    voiceCleanupStarted.current = true;
    try {
      await voicePrepare.current?.catch(() => undefined);
      if (stopFirst) await recorder.stop();
    } catch {
      // Recorder may already have stopped after a system interruption.
    }
    // useAudioRecorder releases its native object on unmount. stop/prepare may
    // settle after that release, so even reading uri can throw during cleanup.
    let uri = recorderUri.current;
    try { uri = recorder.uri ?? uri; } catch { /* Use the URI cached while recording. */ }
    recorderUri.current = null;
    if (uri) {
      try { await FileSystem.deleteAsync(uri, { idempotent: true }); } catch { /* App cache remains private; OS clears cache. */ }
    }
    const release = releaseAudio.current;
    releaseAudio.current = null;
    try { await release?.(); } catch { /* Audio session may have reset. */ }
  }, [recorder]);

  const finishVoice = useCallback(async (message: string) => {
    await deleteRecording(true);
    setNotice(message);
    setState('complete');
  }, [deleteRecording]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      const active = nextState === 'active';
      setAppActive(active);
      if (!active && kind === 'voice' && state === 'running') {
        void finishVoice('Recording stopped and deleted when you left the app.');
      }
    });
    return () => subscription.remove();
  }, [finishVoice, kind, state]);

  useEffect(() => {
    if (state !== 'running' || !appActive) return;
    const timer = setInterval(() => {
      setSecondsLeft((current) => Math.max(0, current - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [appActive, state]);

  useEffect(() => {
    if (state !== 'running' || secondsLeft > 0) return;
    if (kind === 'voice') void finishVoice('One-minute recording ended and temporary audio was deleted.');
    else setState('complete');
  }, [finishVoice, kind, secondsLeft, state]);

  useEffect(() => {
    if (kind === 'voice' && state === 'complete' && !voiceCleanupStarted.current) {
      void deleteRecording(true);
    }
  }, [deleteRecording, kind, state]);

  useEffect(() => () => {
    voiceEpoch.current++;
    if (kind === 'voice') void deleteRecording(true);
  }, [deleteRecording, kind, user?.id]);

  const start = useCallback(async () => {
    if (!user?.id) return;
    setError(null);
    setNotice(null);
    setSecondsLeft(kind === 'body-reset' ? 30 : 60);
    if (kind === 'voice') {
      if (getAudioOwner() === 'reset') {
        setError('Pause Mind Reset before recording. You can resume it afterwards.');
        return;
      }
      if (voiceStarting.current) return;
      voiceStarting.current = true;
      const epoch = voiceEpoch.current;
      const current = () => epoch === voiceEpoch.current;
      try {
        const permission = await requestRecordingPermissionsAsync();
        if (!current()) return;
        if (!permission.granted) {
          setError('Microphone access is needed to record a voice note. You can change this in device settings.');
          return;
        }
        voiceCleanupStarted.current = false;
        const release = await acquireAudio('recording');
        if (!current()) { await release(); return; }
        releaseAudio.current = release;
        voicePrepare.current = recorder.prepareToRecordAsync();
        await voicePrepare.current;
        voicePrepare.current = null;
        if (!current()) { await deleteRecording(true); return; }
        recorder.record({ forDuration: 60 });
        recorderUri.current = recorder.uri;
      } catch {
        await deleteRecording(true);
        if (current()) setError('Recording could not start. Please try again.');
        return;
      } finally {
        voiceStarting.current = false;
      }
    }
    setState('running');
  }, [deleteRecording, kind, recorder, user?.id]);

  const keepDraft = useCallback(async () => {
    const trimmed = draft.trim();
    if (!trimmed || !user || saving || journalSaveInFlight.current) return;
    journalSaveInFlight.current = true;
    setSaving(true);
    setError(null);
    try {
      await journal.createEntry(trimmed, 'Brain dump');
      onClose();
      Alert.alert('Saved to Journal', 'Your brain dump is saved using your normal Journal history and sync.');
    } catch {
      setError('We could not save this to your Journal. Your draft remains here so you can try again.');
    } finally {
      journalSaveInFlight.current = false;
      setSaving(false);
    }
  }, [draft, journal, onClose, saving, user]);

  const title = kind === 'voice' ? 'Voice note' : kind === 'brain-dump' ? 'Brain dump' : 'Shoulders / jaw reset';

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaProvider style={{ flex: 1 }}>
      <SafeAreaView edges={['top', 'bottom']} className="flex-1 bg-dark">
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View className="px-lg pt-lg">
            <AppTopBar leftAccessory={(
              <Pressable
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel={state === 'complete' ? 'Back to Mind' : 'Close quick fix'}
                hitSlop={8}
                className="h-[44px] w-[44px] items-center justify-center rounded-full border border-track bg-surface-raised"
              >
                <Feather name={state === 'complete' ? 'arrow-left' : 'x'} size={20} color={colors.text} />
              </Pressable>
            )} />
          </View>
          <ScrollView
            className="flex-1"
            contentContainerClassName={rings ? 'flex-grow gap-[16px] px-[20px] py-[20px]' : 'flex-grow gap-lg px-lg py-lg'}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            showsVerticalScrollIndicator={false}
          >
            <View className={rings ? 'flex-grow justify-center gap-[16px]' : 'flex-grow justify-center gap-lg'}>
                <View className="gap-sm">
                  <Text className="font-heading text-white text-[32px] uppercase">{title}</Text>
                  {kind === 'voice' ? <Text className="font-body text-muted-text text-[14px]">Private, temporary recording. Maximum 60 seconds. Deleted when session ends.</Text> : null}
                  {kind === 'voice' && resetSession.started && !resetSession.finished ? <View className="gap-sm">
                    <Text className="font-body text-white text-[14px]">Pause Mind Reset before recording. Resume it when your recording has ended.</Text>
                    <Pressable accessibilityRole="button" onPress={resetSession.pause} className="min-h-[44px] justify-center"><Text className="font-heading-bold text-lime text-[16px]">Pause Mind Reset</Text></Pressable>
                  </View> : null}
                  {kind === 'brain-dump' ? <Text className="font-body text-muted-text text-[14px]">Write without editing. Keep it in Journal or discard it.</Text> : null}
                </View>

                {state === 'ready' ? <Button label={kind === 'voice' ? 'Start voice note' : 'Start 1-minute timer'} onPress={() => void start()} /> : null}
                {state === 'running' ? (
                  <View className="gap-lg">
                    <Text accessibilityLiveRegion="polite" className="font-heading text-lime text-[42px] text-center">{formatTime(secondsLeft)}</Text>
                    {kind === 'brain-dump' ? <MultilineTextInput value={draft} onChangeText={setDraft} autoFocus placeholder="Let it out..." placeholderTextColor="rgba(255,255,255,0.6)" textAlignVertical="top" accessibilityLabel="Brain dump draft" className="min-h-[300px] rounded-[20px] border border-track bg-surface p-md font-body text-white text-[15px] leading-[22px]" /> : null}
                    {kind === 'voice' ? <Text className="font-body text-muted-text text-center">Recording stays on this device and will be deleted when you finish.</Text> : null}
                    {kind === 'body-reset' ? <Text className="font-body text-white text-[17px] leading-[26px]">{RESET_STEPS[1].instruction}</Text> : null}
                    <Pressable onPress={() => kind === 'voice' ? void finishVoice('Recording stopped and temporary audio was deleted.') : setState('complete')} accessibilityRole="button" accessibilityLabel="Finish quick fix now" className="min-h-[44px] items-center justify-center"><Text className="font-heading-bold text-lime uppercase">Finish now</Text></Pressable>
                  </View>
                ) : null}

                {state === 'complete' ? (
                  <View className="gap-md">
                    {kind === 'brain-dump' ? (
                      <>
                        <Text className="font-body text-white text-[14px] leading-[21px]">{user ? 'Keep this draft in your Journal, or discard it.' : 'Your draft is private and unsaved.'}</Text>
                        <MultilineTextInput value={draft} onChangeText={setDraft} placeholder="Your draft" placeholderTextColor="rgba(255,255,255,0.6)" textAlignVertical="top" accessibilityLabel="Brain dump draft to keep or discard" className="min-h-[240px] rounded-[20px] border border-track bg-surface p-md font-body text-white text-[15px] leading-[22px]" />
                        {user ? <Button label="Keep in Journal" loadingLabel="Saving…" loading={saving} disabled={!draft.trim()} onPress={() => void keepDraft()} /> : <Text className="font-body text-subtle text-[15px]">This draft stays here until you close it. Sign in before writing to save future entries.</Text>}
                        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Discard brain dump" className="min-h-[44px] items-center justify-center"><Text className="font-heading-bold text-muted-text uppercase">Discard</Text></Pressable>
                      </>
                    ) : <Button label="Done" onPress={onClose} />}
                  </View>
                ) : null}
                <InlineFormError modalTitle="Quick fixes" message={error} />
                <MessageModal title="Voice note" message={notice} onDismissed={() => setNotice(null)} />
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}

function formatTime(seconds: number) {
  return `0:${String(seconds).padStart(2, '0')}`;
}
