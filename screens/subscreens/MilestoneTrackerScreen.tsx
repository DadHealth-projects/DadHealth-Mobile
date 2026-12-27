import MessageModal from '../../components/ui/MessageModal';
import { webUrl } from '../../lib/webUrl';
import { FormScrollView as ScrollView } from '../../components/FormKeyboard';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, Image, Keyboard, Modal, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useIsFocused, useNavigation, type NavigationProp } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';

import AppTopBar from '../../components/AppTopBar';
import InlineFormError, { type FormMessage } from '../../components/InlineFormError';
import LimeButton from '../../components/LimeButton';
import MultilineTextInput from '../../components/MultilineTextInput';
import ProUpgradeSection from '../../components/ProUpgradeSection';
import ScreenHero from '../../components/mockup/ScreenHero';
import { useAuth } from '../../contexts/AuthContext';
import { useNetworkStatus } from '../../contexts/NetworkContext';
import { useDashboard } from '../../hooks/useDashboard';
import { useEntitlement } from '../../hooks/useEntitlement';
import { trackEvent } from '../../lib/analytics';
import { PRO_LOCKS } from '../../lib/proMoments';
import { navigateToProSubscription } from '../../lib/proNavigation';
import { supabase } from '../../lib/supabase';
import {
  resolveMilestonePhotoUrls,
  MILESTONE_PHOTO_URL_TTL,
} from '../../lib/milestonePhotoUrls';
import { markDashboardStale } from '../../lib/dashboardFreshness';
import type { AppStackParamList } from '../../navigation/AppNavigator';
import { colors } from '../../theme';

type Milestone = { id: string; date: string; text: string; tag: string; photo_url: string | null };
type PreparedPhoto = { uri: string; name: string; type: string };

const WEB_URL = webUrl;
const STORAGE_LIMIT = 500 * 1024 * 1024;
const STORAGE_WARNING = 450 * 1024 * 1024;

export default function MilestoneTrackerScreen() {
  const { user } = useAuth();
  return <MilestoneTrackerContent key={user?.id ?? 'signed-out'} />;
}

function MilestoneTrackerContent() {
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  const { user, session } = useAuth();
  const { isOffline, showOfflineAction } = useNetworkStatus();
  const { data: dashboardData, refresh: refreshDashboard } = useDashboard(user?.id);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [loading, setLoading] = useState(Boolean(user));
  const saveLock = useRef(false);
  const [receipt, setReceipt] = useState<'saved' | 'updated' | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<FormMessage>(null);
  const [milestonesLoadedOwner, setMilestonesLoadedOwner] = useState<string | null>(null);
  const [date, setDate] = useState(new Date());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [note, setNote] = useState('');
  const [tag, setTag] = useState('moment');
  const [photo, setPhoto] = useState<PreparedPhoto | null>(null);
  const [photoTarget, setPhotoTarget] = useState<string | null>(null);
  const [selectedPhoto, setSelectedPhoto] = useState<string | null>(null);
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
  const isFocused = useIsFocused();
  const signingRequest = useRef(0);
  const milestoneRequest = useRef(0);
  const hasAuthoritativeMilestones = useRef(false);
  const [photoRevision, setPhotoRevision] = useState(0);
  const signedPhotos = useRef<Record<string, {
    url: string;
    reference: string;
    expiresAt: number;
  }>>({});
  const [selectedMilestone, setSelectedMilestone] = useState<Milestone | null>(null);
  const [storageBytes, setStorageBytes] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!user?.id) { setLoading(false); return; }
    if (isOffline) { setLoading(false); return; }
    const request = ++milestoneRequest.current;
    setLoading(true);
    const [milestoneResult, storageResult] = await Promise.all([
      supabase.from('milestones').select('id,date,text,tag,photo_url').eq('user_id', user.id).order('date', { ascending: false }),
      supabase.storage.from('milestone-photos').list(user.id, { limit: 1000 }),
    ]);
    if (request !== milestoneRequest.current) return;
    if (milestoneResult.error) {
      setMilestonesLoadedOwner(null);
    } else {
      setMilestonesLoadedOwner(user.id);
      hasAuthoritativeMilestones.current = true;
      setMilestones((milestoneResult.data ?? []) as Milestone[]);
      setStorageBytes((storageResult.data ?? []).reduce((sum, item) => sum + (Number(item.metadata?.size) || 0), 0));
    }
    setLoading(false);
  }, [isOffline, user?.id]);

  useEffect(() => {
    if (
      hasAuthoritativeMilestones.current ||
      milestones.length > 0 ||
      !dashboardData?.milestones.length
    ) return;
    setMilestones(dashboardData.milestones.map((milestone) => ({ ...milestone, tag: 'moment' })));
  }, [dashboardData?.milestones, milestones.length]);

  useEffect(() => { void refresh(); }, [refresh]);

  useEffect(() => {
    const owner = user?.id;
    if (!owner) return;

    let active = true;
    let inFlight = false;

    const references = milestones.filter(item => item.photo_url);

    const publishValidUrls = () => {
      const now = Date.now();
      const valid: typeof signedPhotos.current = {};
      const urls: Record<string, string> = {};

      for (const item of references) {
        const cached = signedPhotos.current[item.id];

        if (
          cached &&
          cached.reference === item.photo_url &&
          cached.expiresAt > now
        ) {
          valid[item.id] = cached;
          urls[item.id] = cached.url;
        }
      }

      signedPhotos.current = valid;
      setPhotoUrls(urls);
    };

    const renew = async () => {
      if (!active || inFlight || isOffline || !isFocused) return;

      const now = Date.now();
      const pending = references.filter(item => {
        const cached = signedPhotos.current[item.id];

        return !cached ||
          cached.reference !== item.photo_url ||
          cached.expiresAt <= now + 60_000;
      });

      if (pending.length === 0) return;

      inFlight = true;
      const request = ++signingRequest.current;
      const startedAt = Date.now();

      try {
        const { data } = await supabase.auth.getSession();
        if (!active || data.session?.user.id !== owner) return;

        const urls = await resolveMilestonePhotoUrls(
          owner,
          pending,
          (paths, expiresIn) =>
            supabase.storage
              .from('milestone-photos')
              .createSignedUrls(paths, expiresIn)
        );

        if (!active || request !== signingRequest.current) return;

        for (const item of pending) {
          const url = urls[item.id];

          if (url && item.photo_url) {
            signedPhotos.current[item.id] = {
              url,
              reference: item.photo_url,
              expiresAt: startedAt + MILESTONE_PHOTO_URL_TTL * 1000,
            };
          }
        }
      } catch {
        // Preserve only still-valid, unchanged photo references.
      } finally {
        inFlight = false;

        if (active && request === signingRequest.current) {
          publishValidUrls();
        }
      }
    };

    publishValidUrls();

    if (references.length === 0) return;

    void renew();

    const interval = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      publishValidUrls();
      void renew();
    }, 60_000);

    const foreground = AppState.addEventListener('change', state => {
      if (state === 'active') {
        publishValidUrls();
        void renew();
      }
    });

    return () => {
      active = false;
      signingRequest.current++;
      clearInterval(interval);
      foreground.remove();
    };
  }, [user?.id, milestones, isFocused, isOffline, photoRevision]);

  useEffect(() => {
    if (selectedPhoto && !photoUrls[selectedPhoto]) {
      setSelectedPhoto(null);
    }
  }, [selectedPhoto, photoUrls]);

  const invalidatePhoto = useCallback((milestoneId: string) => {
    signingRequest.current++;
    milestoneRequest.current++;
    hasAuthoritativeMilestones.current = true;
    setLoading(false);
    delete signedPhotos.current[milestoneId];

    setPhotoUrls(previous => {
      const next = { ...previous };
      delete next[milestoneId];
      return next;
    });

    setSelectedPhoto(previous =>
      previous === milestoneId ? null : previous
    );

    setPhotoRevision(previous => previous + 1);
  }, []);

  const uploadPhoto = useCallback(async (milestoneId: string, selected: PreparedPhoto) => {
    if (!session?.access_token) return false;
    if (isOffline) { showOfflineAction('milestone_update'); return false; }
    setPhotoTarget(milestoneId);
    try {
      const form = new FormData();
      form.append('photo', selected as unknown as Blob);
      const response = await fetch(`${WEB_URL}/api/milestones/${milestoneId}/photo`, { method: 'POST', headers: { Authorization: `Bearer ${session.access_token}` }, body: form });
      if (!response.ok) throw new Error('upload_failed');
      invalidatePhoto(milestoneId);
      trackEvent('milestone_photo_uploaded', { milestone_id: milestoneId }, user?.id);
      await refresh(); await refreshDashboard();
      return true;
    } catch { return false; }
    finally { setPhotoTarget(null); }
  }, [invalidatePhoto, isOffline, refresh, refreshDashboard, session?.access_token, showOfflineAction, user?.id]);

  const pickPhoto = useCallback(async (target?: string) => {
    const reportPhotoProblem = (problem: string) => setFormError(problem);
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) { reportPhotoProblem('Photo access is required to choose a milestone photo.'); return; }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    if (result.canceled || !result.assets[0]) return;
    const asset = result.assets[0];
    try {
      const largest = Math.max(asset.width, asset.height);
      const resize = largest > 1600
        ? (asset.width >= asset.height ? { width: 1600 } : { height: 1600 })
        : undefined;
      const prepared = await ImageManipulator.manipulateAsync(asset.uri, resize ? [{ resize }] : [], { compress: 0.82, format: ImageManipulator.SaveFormat.JPEG });
      const nextPhoto = { uri: prepared.uri, name: 'milestone.jpg', type: 'image/jpeg' };
      if (target) {
        if (!await uploadPhoto(target, nextPhoto)) reportPhotoProblem('We could not save the milestone photo. Please try again.');
      } else { setPhoto(nextPhoto); setFormError(null); }
    } catch { reportPhotoProblem('We could not prepare that photo. Try another image.'); }
  }, [uploadPhoto]);

  const saveMilestone = useCallback(async () => {
    if (saveLock.current) return;
    const text = note.trim();
    if (!user?.id || !text) { setFormError({ inline: 'Add a short milestone note first.' }); return; }
    if (isOffline) { showOfflineAction('milestone_update'); return; }
    saveLock.current = true;
    setSaving(true); setFormError(null);
    try {
      const values = { date: date.toISOString().slice(0, 10), text, tag: tag.trim() || 'moment' };
      const saveResult = editingId
        ? await supabase.from('milestones').update(values).eq('id', editingId).eq('user_id', user.id).select('id').single()
        : await supabase.from('milestones').insert({ user_id: user.id, ...values }).select('id').single();
      if (saveResult.error || !saveResult.data?.id) setFormError('We could not save this milestone. Please try again.');
      else {
        markDashboardStale(user.id);
        trackEvent(editingId ? 'milestone_updated' : 'milestone_logged', { tag: tag.trim() || 'moment', date: date.toISOString().slice(0, 10), text_length: text.length }, user.id);
        const photoSaved = !photo || await uploadPhoto(saveResult.data.id, photo);
        if (photoSaved) setReceipt(editingId ? 'updated' : 'saved');
        else setFormError('Your milestone was saved, but the photo could not be added. Try adding the photo again.');
        setNote(''); setTag('moment'); setPhoto(null); setEditingId(null); setDate(new Date());
        await refresh(); await refreshDashboard();
      }
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }, [date, editingId, isOffline, note, photo, refresh, refreshDashboard, showOfflineAction, tag, uploadPhoto, user?.id]);

  const editMilestone = useCallback((milestone: Milestone) => {
    setEditingId(milestone.id);
    setDate(new Date(`${milestone.date}T12:00:00`));
    setNote(milestone.text);
    setTag(milestone.tag);
    setPhoto(null);
    setFormError(null);
  }, []);

  const cancelEdit = useCallback(() => {
    setEditingId(null);
    setDate(new Date());
    setNote('');
    setTag('moment');
    setPhoto(null);
    setFormError(null);
  }, []);

  const deleteMilestone = useCallback((milestone: Milestone) => {
    Alert.alert('Delete milestone?', 'This milestone and its photo will be permanently removed.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => {
        if (!user?.id) return;
        if (isOffline) { showOfflineAction('milestone_update'); return; }
        setPhotoTarget(milestone.id);
        void (async () => {
          try {
            if (milestone.photo_url) {
              if (!session?.access_token) throw new Error('auth_required');
              const photoResponse = await fetch(`${WEB_URL}/api/milestones/${milestone.id}/photo`, { method: 'DELETE', headers: { Authorization: `Bearer ${session.access_token}` } });
              if (!photoResponse.ok) throw new Error('photo_delete_failed');
              invalidatePhoto(milestone.id);
              setMilestones(previous => previous.map(item =>
                item.id === milestone.id
                  ? { ...item, photo_url: null }
                  : item
              ));
              setSelectedMilestone(previous =>
                previous?.id === milestone.id
                  ? { ...previous, photo_url: null }
                  : previous
              );
            }
            const { error: deleteError } = await supabase.from('milestones').delete().eq('id', milestone.id).eq('user_id', user.id);
            if (deleteError) throw deleteError;
            invalidatePhoto(milestone.id);
            setMilestones(previous =>
              previous.filter(item => item.id !== milestone.id)
            );
            setSelectedMilestone(previous =>
              previous?.id === milestone.id ? null : previous
            );
            if (editingId === milestone.id) cancelEdit();
            trackEvent('milestone_deleted', { milestone_id: milestone.id }, user.id);
            await refresh();
            await refreshDashboard();
          } catch {
            setFormError('We could not delete this milestone. Please try again.');
          } finally {
            setPhotoTarget(null);
          }
        })();
      } },
    ]);
  }, [cancelEdit, editingId, invalidatePhoto, isOffline, refresh, refreshDashboard, session?.access_token, showOfflineAction, user?.id]);

  const removePhoto = useCallback((milestone: Milestone) => {
    Alert.alert('Remove photo?', 'The milestone will remain in your history.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => {
      if (!session?.access_token) return;
      if (isOffline) { showOfflineAction('milestone_update'); return; }
      setPhotoTarget(milestone.id);
      void fetch(`${WEB_URL}/api/milestones/${milestone.id}/photo`, { method: 'DELETE', headers: { Authorization: `Bearer ${session.access_token}` } })
        .then((response) => {
          if (!response.ok) throw new Error('remove_failed');

          invalidatePhoto(milestone.id);

          setMilestones(previous => previous.map(item =>
            item.id === milestone.id
              ? { ...item, photo_url: null }
              : item
          ));

          setSelectedMilestone(previous =>
            previous?.id === milestone.id
              ? { ...previous, photo_url: null }
              : previous
          );

          return refresh();
        })
        .then(() => refreshDashboard())
        .catch(() => setFormError('We could not remove the milestone photo. Please try again.'))
        .finally(() => setPhotoTarget(null));
    } }]);
  }, [invalidatePhoto, isOffline, refresh, refreshDashboard, session?.access_token, showOfflineAction]);

  const nearLimit = storageBytes >= STORAGE_WARNING;
  const entitlement = useEntitlement({ isPro: dashboardData?.isPro ?? null, trialActive: dashboardData?.trialActive ?? null, loading: dashboardData == null });
  const photoAccess = entitlement.can('milestone_photos');
  const effectiveIsPro = photoAccess === true;
  const entitlementKnown = photoAccess !== null;
  const dateLabel = useMemo(() => date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }), [date]);

  return <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.dark }}><ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerClassName="px-[20px] pt-lg pb-xl gap-[20px]"><AppTopBar leftAccessory={<Pressable onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Go back" className="h-[44px] w-[44px] rounded-full border border-track bg-surface-raised items-center justify-center"><Feather name="chevron-left" size={20} color={colors.text} /></Pressable>} /><ScreenHero eyebrow="Milestone tracker" headline={'Moments worth\nremembering'} sub="Log the moments that matter." />
    {!user ? <LimeButton label="Log in to continue" onPress={() => navigation.navigate('Login')} /> : loading ? <View className="gap-sm">{[0,1,2].map((item) => <View key={item} className="h-[100px] rounded-button bg-white/5" />)}</View> : <View style={{ gap: 24 }}>
      <View className="rounded-[24px] bg-surface" style={{ padding: 18, gap: 16 }}><Pressable onPress={() => setShowDatePicker((visible) => !visible)} accessibilityRole="button" accessibilityState={{ expanded: showDatePicker }} accessibilityLabel={showDatePicker ? 'Close milestone date picker' : 'Choose milestone date'} className="min-h-[56px] flex-row items-center justify-between rounded-[16px] bg-surface-raised px-[14px] py-[10px]"><Text className="font-heading-bold text-white uppercase" style={{ fontSize: 14, lineHeight: 20 }}>{dateLabel}</Text><Feather name="calendar" size={18} color={colors.lime} /></Pressable>{showDatePicker ? <View className="rounded-[16px] bg-surface-raised p-[8px] gap-sm"><DateTimePicker value={date} maximumDate={new Date()} mode="date" display={Platform.OS === 'ios' ? 'inline' : 'default'} themeVariant="dark" onChange={(_event: DateTimePickerEvent, value?: Date) => { if (Platform.OS !== 'ios') setShowDatePicker(false); if (value) setDate(value); }} />{Platform.OS === 'ios' ? <Pressable onPress={() => setShowDatePicker(false)} accessibilityRole="button" className="min-h-[44px] items-center justify-center rounded-full bg-lime"><Text className="font-heading-bold text-dark text-[13px] uppercase">Done</Text></Pressable> : null}</View> : null}<MultilineTextInput value={note} onChangeText={(value) => { setNote(value); setFormError(null); }} placeholder="First bike ride, school play, big laugh..." placeholderTextColor={colors.tertiaryText} textAlignVertical="top" className="min-h-[120px] rounded-[16px] border border-track bg-surface-raised font-body text-white" style={{ padding: 16, fontSize: 14, lineHeight: 22 }} /><TextInput value={tag} onChangeText={(value) => { setTag(value); setFormError(null); }} placeholder="Tag" placeholderTextColor={colors.tertiaryText} returnKeyType="done" onSubmitEditing={() => Keyboard.dismiss()} className="min-h-[48px] rounded-[16px] border border-track bg-surface-raised px-[14px] font-body text-white" />
        {photo ? <View className="relative"><Image source={{ uri: photo.uri }} className="h-[180px] w-full rounded-[16px]" resizeMode="cover" /><Pressable onPress={() => setPhoto(null)} accessibilityLabel="Remove selected photo" className="absolute top-sm right-sm h-[36px] w-[36px] rounded-full bg-dark/90 items-center justify-center"><Feather name="x" size={18} color={colors.text} /></Pressable></View> : null}
        {editingId ? <View className="flex-row items-center justify-between"><Text className="font-heading-bold text-lime uppercase" style={{ fontSize: 12, lineHeight: 18 }}>Editing milestone</Text><Pressable onPress={cancelEdit} accessibilityRole="button"><Text className="font-heading-bold text-tertiary-text text-[11px] uppercase">Cancel</Text></Pressable></View> : null}
        <InlineFormError modalTitle="Bond milestones" message={isOffline ? null : formError} />
        {effectiveIsPro
          ? <View className="flex-row" style={{ gap: 12 }}><Pressable onPress={() => void pickPhoto()} className="flex-1 min-h-[48px] flex-row gap-sm rounded-full bg-surface-raised border border-track items-center justify-center px-[10px]"><Feather name="image" size={16} color={colors.lime} /><Text className="font-heading-bold text-white text-[11px] uppercase">{photo ? 'Change photo' : 'Add photo'}</Text></Pressable><View className="flex-1"><LimeButton label={editingId ? 'Update milestone' : 'Save milestone'} loadingLabel="Saving…" onPress={() => void saveMilestone()} loading={saving} disabled={!note.trim()} /></View></View>
          : <LimeButton label={editingId ? 'Update milestone' : 'Save milestone'} loadingLabel="Saving…" onPress={() => void saveMilestone()} loading={saving} disabled={!note.trim()} />}
      </View>
      {!effectiveIsPro && entitlementKnown ? <ProUpgradeSection moment={PRO_LOCKS.milestonePhotos} source="milestone_photos" feature="milestone_photos" userId={user?.id} onPress={() => navigateToProSubscription(navigation, 'milestone_photos', 'Milestone photos and insights', user?.id, 'lock')} size="sm" /> : null}
      {nearLimit ? <View className="rounded-[16px] border border-lime/30 bg-lime/10 p-[16px]"><Text className="font-body text-tertiary-text text-[14px]" style={{ lineHeight: 22 }}>Photo storage: {formatStorage(storageBytes)} of {formatStorage(STORAGE_LIMIT)}.</Text></View> : null}
      <View style={{ gap: 16 }}><Text className="font-heading-bold text-lime text-[13px] tracking-label uppercase">Your milestones</Text>{milestones.length === 0 && (milestonesLoadedOwner !== user?.id || isOffline) ? null : milestones.length === 0 ? <Text className="font-body text-muted-text text-[14px]" style={{ lineHeight: 22 }}>No milestones yet.</Text> : milestones.map((milestone) => <View key={milestone.id} className="rounded-[24px] bg-surface" style={{ padding: 18, gap: 16 }}>{milestone.photo_url ? <View>{photoUrls[milestone.id] ? <Pressable onPress={() => setSelectedPhoto(milestone.id)}><Image source={{ uri: photoUrls[milestone.id] }} className="h-[170px] w-full rounded-[16px]" resizeMode="cover" /></Pressable> : <Text className="font-body text-muted-text text-[14px]" style={{ lineHeight: 22 }}>Photo temporarily unavailable.</Text>}</View> : null}<View className="flex-row items-start" style={{ gap: 12 }}><View className="rounded-[10px] bg-lime px-[10px] py-[8px] self-start"><Text className="font-heading-bold text-dark uppercase" style={{ fontSize: 11, lineHeight: 16 }}>{formatMilestoneDate(milestone.date)}</Text></View><View className="flex-1" style={{ gap: 6, minWidth: 0 }}><Text className="font-body text-white" style={{ fontSize: 15, lineHeight: 24 }}>{milestone.text}</Text><Text className="font-heading-bold text-tertiary-text uppercase" style={{ fontSize: 11, lineHeight: 17, marginTop: 6, letterSpacing: 0.5 }}>{milestone.tag}</Text></View></View><View className="flex-row flex-wrap" style={{ gap: 10 }}><Pressable onPress={() => setSelectedMilestone(milestone)} className="min-h-[44px] rounded-full bg-surface-raised px-[14px] justify-center"><Text className="font-heading-bold text-lime uppercase" style={{ fontSize: 12, lineHeight: 18 }}>View</Text></Pressable><Pressable onPress={() => editMilestone(milestone)} disabled={photoTarget === milestone.id} className="min-h-[44px] rounded-full bg-surface-raised px-[14px] justify-center"><Text className="font-heading-bold text-lime uppercase" style={{ fontSize: 12, lineHeight: 18 }}>Edit</Text></Pressable><Pressable onPress={() => deleteMilestone(milestone)} disabled={photoTarget === milestone.id} className="min-h-[44px] rounded-full bg-surface-raised px-[14px] justify-center"><Text className="font-heading-bold text-red-300 uppercase" style={{ fontSize: 12, lineHeight: 18 }}>Delete</Text></Pressable>{effectiveIsPro ? <Pressable onPress={() => void pickPhoto(milestone.id)} disabled={photoTarget === milestone.id} className="min-h-[44px] rounded-full bg-surface-raised px-[14px] justify-center"><Text className="font-heading-bold text-lime uppercase" style={{ fontSize: 12, lineHeight: 18 }}>{milestone.photo_url ? 'Replace photo' : 'Add photo'}</Text></Pressable> : null}{effectiveIsPro && milestone.photo_url ? <Pressable onPress={() => removePhoto(milestone)} disabled={photoTarget === milestone.id} className="min-h-[44px] rounded-full bg-surface-raised px-[14px] justify-center"><Text className="font-heading-bold text-red-300 uppercase" style={{ fontSize: 12, lineHeight: 18 }}>Remove photo</Text></Pressable> : null}</View></View>)}</View>
    </View>}
  </ScrollView>
  {isFocused && receipt ? (
    <MessageModal success title={`Milestone ${receipt}`} message={`Your Bond milestone has been ${receipt}.`}
      dismissLabel="Done" onDismissed={() => setReceipt(null)} />
  ) : null}
  <Modal visible={Boolean(selectedMilestone)} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setSelectedMilestone(null)}><SafeAreaView edges={['top', 'bottom']} className="flex-1 bg-dark"><ScrollView contentContainerStyle={{ padding: 20, gap: 24 }}><View className="flex-row items-center justify-between"><Text className="font-heading-bold text-white text-[22px] uppercase">Milestone memory</Text><Pressable onPress={() => setSelectedMilestone(null)} accessibilityRole="button" accessibilityLabel="Close memory" className="h-[44px] w-[44px] rounded-full border border-track bg-surface-raised items-center justify-center"><Feather name="x" size={20} color={colors.text} /></Pressable></View>{selectedMilestone && photoUrls[selectedMilestone.id] ? <Image source={{ uri: photoUrls[selectedMilestone.id] }} className="h-[320px] w-full rounded-[24px]" resizeMode="cover" /> : <View className="h-[180px] items-center justify-center rounded-[24px] bg-surface"><Feather name="heart" size={30} color={colors.lime} /></View>}<View className="rounded-[24px] bg-surface" style={{ padding: 20, gap: 16 }}><View className="flex-row flex-wrap items-center gap-sm"><Text className="font-heading-bold text-lime text-[12px] uppercase">{selectedMilestone ? formatMilestoneDate(selectedMilestone.date) : ''}</Text><Text className="font-heading-bold text-tertiary-text text-[11px] uppercase">{selectedMilestone?.tag}</Text></View><Text className="font-body text-white text-[20px] leading-[30px]">{selectedMilestone?.text}</Text></View></ScrollView></SafeAreaView></Modal><Modal visible={Boolean(selectedPhoto && photoUrls[selectedPhoto])} transparent animationType="fade" onRequestClose={() => setSelectedPhoto(null)}><Pressable onPress={() => setSelectedPhoto(null)} className="flex-1 bg-black/95 items-center justify-center p-lg"><Image source={{ uri: selectedPhoto ? photoUrls[selectedPhoto] : undefined }} className="w-full h-[70%]" resizeMode="contain" /><View className="absolute top-xl right-lg h-[44px] w-[44px] rounded-full bg-white/10 items-center justify-center"><Feather name="x" size={22} color={colors.text} /></View></Pressable></Modal></SafeAreaView>;
}

function formatStorage(bytes: number) { return `${Math.round((bytes / 1024 / 1024) * 10) / 10}MB`; }
function formatMilestoneDate(value: string) { return new Date(`${value}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); }
