import ButtonLoadingLine from '../../components/ui/ButtonLoadingLine';
import { webUrl } from '../../lib/webUrl';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Image, Modal, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';

import IconButton from '../../components/ui/IconButton';
import ListRow from '../../components/ui/ListRow';
import MessageModal from '../../components/ui/MessageModal';
import SectionLabel from '../../components/ui/SectionLabel';
import StackHeader from '../../components/ui/StackHeader';
import StackScreen from '../../components/ui/StackScreen';
import Surface from '../../components/ui/Surface';
import { useAuth } from '../../contexts/AuthContext';
import { useNetworkStatus } from '../../contexts/NetworkContext';
import { useDashboard } from '../../hooks/useDashboard';
import { useEntitlement } from '../../hooks/useEntitlement';
import { navigateToProSubscription } from '../../lib/proNavigation';
import { supabase } from '../../lib/supabase';
import type { AppStackParamList } from '../../navigation/AppNavigator';
import { colors } from '../../theme';

const WEB_BASE_URL = webUrl;
const PROFILE_PHOTO_API_URL = `${WEB_BASE_URL}/api/profile/photo`;
const MAX_SOURCE_PHOTO_SIZE = 20 * 1024 * 1024;
const MAX_FUNCTION_UPLOAD_SIZE = 4 * 1024 * 1024;

export default function ProfileScreen() {
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  const { session, user } = useAuth();
  const { isOffline, showOfflineAction } = useNetworkStatus();
  const { data: dashboardData, loading: dashboardLoading, refresh: refreshDashboard } = useDashboard(user?.id);
  const entitlement = useEntitlement({
    isPro: dashboardData?.isPro ?? null,
    trialActive: dashboardData?.trialActive ?? null,
    loading: dashboardLoading,
  });
  const [avatarUrl, setAvatarUrl] = useState<string | null>(typeof user?.user_metadata?.dadhealth_avatar_url === 'string' ? user.user_metadata.dadhealth_avatar_url : null);
  const [photoAction, setPhotoAction] =
    useState<'update' | 'remove' | null>(null);
  const photoBusy = photoAction !== null;
  const [photoPreviewOpen, setPhotoPreviewOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const email = user?.email ?? '0';
  const initial = (user?.email?.[0] ?? '?').toUpperCase();
  // Display-only retention: feature access still comes from canonical entitlement checks.
  const membershipSnapshot = useRef<{
    owner: string | undefined;
    verified: { isPro: boolean; trialActive: boolean } | null;
    retrying: boolean;
  }>({ owner: user?.id, verified: null, retrying: false });
  if (membershipSnapshot.current.owner !== user?.id) {
    membershipSnapshot.current = { owner: user?.id, verified: null, retrying: false };
  }
  if (user?.id && typeof entitlement.isPro === 'boolean') {
    membershipSnapshot.current.verified = {
      isPro: entitlement.isPro,
      trialActive: entitlement.trialActive === true,
    };
  }
  const verifiedMembership = membershipSnapshot.current.verified;
  const membershipAccess = entitlement.can('mind_plan');
  const membershipTitle = verifiedMembership
    ? verifiedMembership.isPro
      ? verifiedMembership.trialActive ? 'Trial active' : 'Membership active'
      : 'No active membership'
    : dashboardLoading
      ? 'Membership'
      : 'Unable to load membership';
  const membershipDescription = !verifiedMembership ? null
    : verifiedMembership.isPro
      ? verifiedMembership.trialActive ? 'Your trial includes everything in Dad Health.'
        : 'You have full access to Dad Health.'
      : 'View subscription options or restore a purchase.';
  const retryMembership = useCallback(async () => {
    const scope = membershipSnapshot.current;
    if (!scope.owner || scope.owner !== user?.id || scope.retrying || dashboardLoading) return;
    scope.retrying = true;
    try { await refreshDashboard(); }
    catch { /* Keep the existing card's unknown state; do not infer a connection fault. */ }
    finally { scope.retrying = false; }
  }, [dashboardLoading, refreshDashboard, user?.id]);

  const openMembership = useCallback(() => {
    if (!verifiedMembership) {
      if (!dashboardLoading) void retryMembership();
      return;
    }

    if (membershipAccess === false) {
      navigateToProSubscription(
        navigation,
        'profile_membership',
        'Membership',
        user?.id
      );
      return;
    }

    navigation.navigate('ProSubscription', {
      source: 'profile_membership',
      context: 'Membership',
      feature: 'profile_membership'
    });
  }, [
    verifiedMembership,
    dashboardLoading,
    retryMembership,
    membershipAccess,
    navigation,
    user?.id
  ]);

  useEffect(() => {
    if (!user?.id) return;
    void supabase.from('user_profile').select('avatar_url').eq('user_id', user.id).maybeSingle().then(({ data }) => {
      if (typeof data?.avatar_url === 'string') setAvatarUrl(data.avatar_url);
    });
  }, [user?.id]);

  const pickPhoto = useCallback(async () => {
    if (!session?.access_token) return;
    if (isOffline) { showOfflineAction('profile_photo'); return; }
    setMessage(null);
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) { setMessage('Photo access is required to choose a profile picture.'); return; }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 1 });
    if (result.canceled || !result.assets[0]) return;
    const selectedAsset = result.assets[0];
    if (typeof selectedAsset.fileSize === 'number' && selectedAsset.fileSize > MAX_SOURCE_PHOTO_SIZE) {
      setMessage('Choose a photo smaller than 20 MB.');
      return;
    }
    setPhotoAction('update');
    let responseStatus: number | null = null;
    let apiErrorCode: string | null = null;
    try {
      if (typeof selectedAsset.fileSize !== 'number') {
        const sourceResponse = await fetch(selectedAsset.uri);
        if (!sourceResponse.ok) throw new Error('Unable to read selected image');
        const sourceBlob = await sourceResponse.blob();
        if (sourceBlob.size > MAX_SOURCE_PHOTO_SIZE) {
          setMessage('Choose a photo smaller than 20 MB.');
          return;
        }
      }
      const prepared = await ImageManipulator.manipulateAsync(selectedAsset.uri, [{ resize: { width: 800, height: 800 } }], { compress: 0.84, format: ImageManipulator.SaveFormat.JPEG });
      const imageResponse = await fetch(prepared.uri);
      if (!imageResponse.ok) {
        throw new Error('Unable to read prepared image');
      }

      const imageBlob = await imageResponse.blob();
      if (imageBlob.size > MAX_FUNCTION_UPLOAD_SIZE) {
        setMessage('This photo could not be compressed enough to upload. Try another photo.');
        return;
      }

      const form = new FormData();
      form.append('photo', imageBlob, 'profile.jpg');
      const response = await fetch(PROFILE_PHOTO_API_URL, { method: 'POST', headers: { Authorization: `Bearer ${session.access_token}` }, body: form });
      responseStatus = response.status;
      const body = await response.json().catch(() => ({}));
      apiErrorCode = typeof body.error === 'string' ? body.error : null;
      if (!response.ok || typeof body.avatar_url !== 'string') throw new Error('upload_failed');
      setAvatarUrl(body.avatar_url);
      await supabase.auth.updateUser({ data: { dadhealth_avatar_url: body.avatar_url } });
      setMessage('Profile photo updated.');
    } catch {
      if (apiErrorCode === 'photo_too_large' || responseStatus === 413) {
        setMessage(responseStatus === 413 && apiErrorCode !== 'photo_too_large'
          ? 'Upload is too large. Try a smaller photo.'
          : 'Choose a photo smaller than 20 MB.');
      } else if (['missing_photo', 'invalid_image', 'unsupported_image_format', 'unsupported_detected_image_format', 'image_processing_failed'].includes(apiErrorCode ?? '')) {
        setMessage('This photo is not a supported image. Choose a JPEG, PNG or iPhone photo.');
      } else if (responseStatus !== null && responseStatus >= 500) {
        setMessage('The server could not save your photo. Try again shortly.');
      } else {
        setMessage('Upload failed. Check your connection and try again.');
      }
    } finally {
      setPhotoAction(null);
    }
  }, [isOffline, session?.access_token, showOfflineAction]);

  const removePhoto = useCallback(() => {
    if (!session?.access_token) return;
    Alert.alert('Remove profile photo?', 'Your account will use your initial instead.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => void (async () => {
        if (isOffline) { showOfflineAction('profile_photo'); return; }
        setPhotoAction('remove'); setMessage(null);
        try {
          const response = await fetch(PROFILE_PHOTO_API_URL, { method: 'DELETE', headers: { Authorization: `Bearer ${session.access_token}` } });
          if (!response.ok) throw new Error('remove_failed');
          setAvatarUrl(null);
          await supabase.auth.updateUser({ data: { dadhealth_avatar_url: null } });
          setMessage('Profile photo removed.');
        } catch { setMessage('We could not remove your profile photo. Please try again.'); }
        finally { setPhotoAction(null); }
      })() },
    ]);
  }, [isOffline, session?.access_token, showOfflineAction]);

  return (
    <StackScreen
      header={<StackHeader title="Profile" meta="Account" onBack={() => navigation.goBack()} />}
      overlay={
        <Modal visible={photoPreviewOpen} transparent animationType="fade" onRequestClose={() => setPhotoPreviewOpen(false)}>
          <SafeAreaView className="flex-1 bg-black/95 px-[20px] py-lg">
            <View className="flex-row justify-end">
              <IconButton icon="x" onPress={() => setPhotoPreviewOpen(false)} accessibilityLabel="Close profile photo" />
            </View>
            <Pressable onPress={() => setPhotoPreviewOpen(false)} accessibilityRole="button" accessibilityLabel="Close profile photo" className="flex-1 items-center justify-center">
              {avatarUrl ? <Image source={{ uri: avatarUrl }} className="w-full aspect-square rounded-full" resizeMode="cover" /> : null}
            </Pressable>
          </SafeAreaView>
        </Modal>
      }
    >
      {!session ? (
        <Surface className="gap-xs py-sm">
          <Text className="font-body text-subtle text-[15px] leading-[21px] pt-sm">You're not signed in.</Text>
          <ListRow icon="log-in" title="Sign in" onPress={() => navigation.navigate('Login')} />
        </Surface>
      ) : (
        <>
          <Surface className="items-center gap-md">
            <Pressable
              onPress={() => avatarUrl && setPhotoPreviewOpen(true)}
              disabled={!avatarUrl}
              accessibilityRole="button"
              accessibilityLabel={avatarUrl ? 'View profile photo' : 'Profile avatar'}
              accessibilityState={{ disabled: !avatarUrl }}
              className="h-[104px] w-[104px] rounded-full overflow-hidden border border-track bg-surface-raised items-center justify-center active:opacity-80"
            >
              {avatarUrl ? <Image source={{ uri: avatarUrl }} className="h-full w-full" resizeMode="cover" /> : <Text maxFontSizeMultiplier={1.2} className="font-heading text-lime text-[44px]">{initial}</Text>}
              {photoBusy ? <View className="absolute inset-0 items-center justify-center bg-black/50"><Text className="font-body-semibold text-white text-[12px] text-center">Updating…</Text></View> : null}
            </Pressable>
            <View className="items-center gap-[2px] self-stretch">
              <Text className="font-heading-bold text-subtle text-[13px] tracking-[2px] uppercase">Signed in as</Text>
              <Text selectable numberOfLines={2} className="font-body-semibold text-white text-[16px] leading-[22px] text-center">{email}</Text>
            </View>
            <View className="flex-row flex-wrap items-center justify-center gap-sm">
              <Pressable onPress={() => void pickPhoto()} disabled={photoBusy} accessibilityRole="button" accessibilityState={{ disabled: photoBusy, busy: photoAction === 'update' }} style={{ opacity: photoBusy ? 0.55 : 1 }} className="min-h-[44px] justify-center rounded-full bg-surface-raised px-md active:opacity-75"><Text className="font-heading-bold text-white text-[13px] tracking-[1.5px] uppercase">{photoAction === 'update' ? 'Updating…' : avatarUrl ? 'Change photo' : 'Add photo'}</Text>{photoAction === 'update' ? <ButtonLoadingLine color="#FFFFFF" /> : null}</Pressable>
              {avatarUrl ? <Pressable onPress={removePhoto} disabled={photoBusy} accessibilityRole="button" accessibilityLabel="Remove profile photo" accessibilityState={{ disabled: photoBusy, busy: photoAction === 'remove' }} style={{ opacity: photoBusy ? 0.55 : 1 }} className="min-h-[44px] justify-center rounded-full bg-danger-tint px-md active:opacity-75"><Text className="font-heading-bold text-danger text-[13px] tracking-[1.5px] uppercase">{photoAction === 'remove' ? 'Removing…' : 'Remove'}</Text>{photoAction === 'remove' ? <ButtonLoadingLine color={colors.danger} /> : null}</Pressable> : null}
            </View>
          </Surface>
          {!isOffline && message ? <MessageModal title="Profile photo" message={message} onDismissed={() => setMessage(null)} /> : null}

          <Surface className="pb-xs">
            <SectionLabel>Membership</SectionLabel>
            <ListRow
              icon="award"
              title={membershipTitle}
              detail={[membershipDescription, !dashboardLoading && !verifiedMembership ? 'Tap to try again' : null].filter(Boolean).join(' ') || undefined}
              onPress={openMembership}
              accessibilityLabel={`Membership. ${membershipTitle}`}
            />
          </Surface>
        </>
      )}
    </StackScreen>
  );
}
