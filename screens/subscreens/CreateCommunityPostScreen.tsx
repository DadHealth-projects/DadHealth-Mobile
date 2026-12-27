import MessageModal from '../../components/ui/MessageModal';
import SkeletonBlock from '../../components/skeleton/SkeletonBlock';
import { FormScrollView as ScrollView } from '../../components/FormKeyboard';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, Switch, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useIsFocused, useNavigation, useRoute, type NavigationProp, type RouteProp } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Crypto from 'expo-crypto';

import AppTopBar from '../../components/AppTopBar';
import InlineFormError from '../../components/InlineFormError';
import LimeButton from '../../components/LimeButton';
import MultilineTextInput from '../../components/MultilineTextInput';
import ScreenHero from '../../components/mockup/ScreenHero';
import { useAuth } from '../../contexts/AuthContext';
import { useNetworkStatus } from '../../contexts/NetworkContext';
import { trackEvent } from '../../lib/analytics';
import { communityTagLabel } from '../../lib/communityLabels';
import { dashboardIcon } from '../../lib/dashboardIcons';
import { supabase } from '../../lib/supabase';
import { markDashboardStale } from '../../lib/dashboardFreshness';
import type { AppStackParamList } from '../../navigation/AppNavigator';
import { colors } from '../../theme';

const TAGS = ['FITNESS', 'MIND', 'BOND'] as const;

export default function CreateCommunityPostScreen() {
  const { user } = useAuth();
  return <PostForm key={user?.id ?? 'guest'} user={user} />;
}

function PostForm({ user }: { user: ReturnType<typeof useAuth>['user'] }) {
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  const route = useRoute<RouteProp<AppStackParamList, 'CreateCommunityPost'>>();
  const isFocused = useIsFocused();
  const [published, setPublished] = useState(false);
  const { isOffline, showOfflineAction } = useNetworkStatus();
  const [body, setBody] = useState('');
  const [tag, setTag] = useState<(typeof TAGS)[number]>('FITNESS');
  const [memberCircles, setMemberCircles] = useState<Array<{ id: string; name: string; icon: string | null; description: string | null; members_count: number | null; visibility: 'public' | 'private' }>>([]);
  const [circleId, setCircleId] = useState<string | null>(route.params?.circleId ?? null);
  const [circlePickerOpen, setCirclePickerOpen] = useState(false);
  const [anonymous, setAnonymous] = useState(true);
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [circlesLoading, setCirclesLoading] = useState(false);
  const [circleRetryKey, setCircleRetryKey] = useState(0);
  const [submissionUncertain, setSubmissionUncertain] = useState(false);
  const [safeToRetry, setSafeToRetry] = useState(false);
  const pendingPost = useRef<{ id: string; signature: string; payload: { id: string; user_id: string | null; circle_id: string | null; content: string; tag: string; anonymous: boolean; author_initials: string; author_name: string; author_meta: string } } | null>(null);

  useEffect(() => {
    if (!user?.id || isOffline) return;
    void (async () => {
      try {
        const { data } = await supabase.from('user_profile').select('display_name').eq('user_id', user.id).maybeSingle();
        setDisplayName(typeof data?.display_name === 'string' ? data.display_name : null);
      } catch {
        setDisplayName(null);
      }
    })();
  }, [isOffline, user?.id]);

  useEffect(() => {
    const requested = route.params?.circleId;
    if (!requested || !user?.id || isOffline) { setMemberCircles([]); setCircleId(null); return; }
    let active = true;
    void (async () => {
      setCirclesLoading(true);
      try {
      const { data: memberships, error: membershipError } = await supabase.from('user_circles').select('circle_id').eq('user_id', user.id);
      if (!active) return;
      const ids = (memberships ?? []).map((row) => String(row.circle_id));
      const { data: circles, error: circlesError } = ids.length
        ? await supabase.from('circles').select('id,name,icon,description,members_count,visibility').in('id', ids)
        : { data: [], error: null };
      if (!active) return;
      if (membershipError || circlesError) { setError('We could not load your Dad Circles. Please try again.'); return; }
      const available = (circles ?? []).map((circle) => ({ id: String(circle.id), name: String(circle.name), icon: typeof circle.icon === 'string' ? circle.icon : null, description: typeof circle.description === 'string' ? circle.description : null, members_count: typeof circle.members_count === 'number' ? circle.members_count : null, visibility: circle.visibility === 'private' ? 'private' as const : 'public' as const }));
      setMemberCircles(available);
      if (requested && !available.some((circle) => circle.id === requested)) {
        setCircleId(null);
        setError('Join this Dad Circle before posting in it.');
      } else {
        setCircleId((current) => requested ?? (current && available.some((circle) => circle.id === current) ? current : available[0]?.id ?? null));
      }
      } catch {
        if (active) setError('We could not load your Dad Circles. Please try again.');
      } finally {
        if (active) setCirclesLoading(false);
      }
    })();
    return () => { active = false; };
  }, [circleRetryKey, isOffline, route.params?.circleId, user?.id]);

  const resolvedName = useMemo(() => resolveDisplayName(displayName, user), [displayName, user]);
  const selectedCircle = memberCircles.find((circle) => circle.id === circleId) ?? null;
  const submit = async () => {
    const content = body.trim();
    if (!user) { navigation.navigate('Login'); return; }
    if (isOffline) { showOfflineAction('community_post'); return; }
    if (!content || saving || savingRef.current) return;
    if (route.params?.circleId && !circleId) { setError('Join a Dad Circle before creating a post.'); return; }
    if (submissionUncertain && !safeToRetry) return;
    const authorName = anonymous ? 'Anonymous' : resolvedName;
    const signature = JSON.stringify([content, tag, anonymous, route.params?.circleId ? circleId : null]);
    let pending = pendingPost.current;
    if (!pending || pending.signature !== signature) {
      const id = Crypto.randomUUID();
      pending = {
        id,
        signature,
        payload: { id, user_id: anonymous ? null : user.id, circle_id: route.params?.circleId ? circleId : null, content, tag, anonymous, author_initials: anonymous ? '?' : initialsFromDisplayName(authorName, user.email), author_name: authorName, author_meta: anonymous ? 'Anonymous · ' : 'Member · ' },
      };
      pendingPost.current = pending;
    }
    savingRef.current = true;
    setSaving(true); setError(null);
    try {
      const { error: insertError } = await supabase
        .from('posts')
        .insert(pending.payload);
      if (insertError) throw insertError;
      markDashboardStale(user.id);
      trackEvent('community_post_created', { tag, anonymous, content_length: content.length }, user.id);
      pendingPost.current = null;
      setSubmissionUncertain(false);
      setPublished(true);
    } catch (requestError) {
      const error = requestError && typeof requestError === 'object'
        ? requestError as Record<string, unknown> : {};
      const code = typeof error.code === 'string' ? error.code : '';
      const message = typeof error.message === 'string' ? error.message : '';
      const hourly = (code === 'P0001' && message === 'community_hourly_post_limit')
        || (code === '23505' && [error.constraint, message, error.details, error.detail, error.hint]
          .some(value => value === 'limit_posts_per_hour'
            || (typeof value === 'string' && value.includes('constraint "limit_posts_per_hour"'))));
      setSafeToRetry(false);
      // Only confirmed rejections release the ID. Connection and unknown completion errors need reconciliation.
      const databaseRejection = /^(?:22|23|42)[A-Z0-9]{3}$/.test(code) || code === 'P0001';
      if (!databaseRejection || isTransportFailure({ code, message })) {
        setSubmissionUncertain(true);
        setError('We could not confirm whether your post was published. Check its status before trying again.');
        return;
      }
      pendingPost.current = null;
      setSubmissionUncertain(false);
      setError(hourly
        ? "You've reached the hourly posting limit. Try again later."
        : 'We could not publish your post. Please try again.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const checkPostStatus = async () => {
    const pending = pendingPost.current;
    if (!pending || !user?.id || savingRef.current || isOffline) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const { data, error: statusError } = await supabase.from('posts').select('id').eq('id', pending.id).maybeSingle();
      if (statusError) { setError('We could not check your post status. Please try again.'); return; }
      if (data) {
        pendingPost.current = null;
        setSubmissionUncertain(false);
        setPublished(true);
      } else {
        setSafeToRetry(true);
        setError('No post was found. You can safely try again.');
      }
    } catch {
      setError('We could not check your post status. Please try again.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-dark">
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets contentContainerClassName="px-lg pt-lg pb-xl gap-xl">
        <AppTopBar leftAccessory={<Pressable onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Go back" className="h-[44px] w-[44px] rounded-full bg-surface-raised border border-track items-center justify-center"><Feather name="chevron-left" size={20} color={colors.text} /></Pressable>} />
        <ScreenHero eyebrow="Dad Health Community" headline={'Share it\nwith the community'} sub="Start a conversation, ask a question or share your experience." />
        <>
          {route.params?.circleId ? <View className="gap-sm">
            <Text className="font-heading-bold text-lime text-[10px] uppercase">Circle</Text>
            {circlesLoading ? <SkeletonBlock width="65%" height={18} /> : null}
            {error === 'We could not load your Dad Circles. Please try again.' ? <Pressable onPress={() => setCircleRetryKey((key) => key + 1)} accessibilityRole="button" className="min-h-[40px] justify-center"><Text className="font-heading-bold text-lime text-[11px] uppercase">Try again</Text></Pressable> : null}
            {circlesLoading && memberCircles.length === 0 ? null : memberCircles.length === 0 ? <Text className="font-body text-muted-text text-[14px]">Join a Dad Circle before posting.</Text> : <>
              <Pressable onPress={() => setCirclePickerOpen((open) => !open)} disabled={submissionUncertain} accessibilityRole="button" accessibilityState={{ expanded: circlePickerOpen, disabled: submissionUncertain }} accessibilityLabel={selectedCircle ? `Selected Circle: ${selectedCircle.name}. Choose another Circle` : 'Choose a Circle'} className="flex-row items-center rounded-[20px] border border-track bg-surface" style={{ minHeight: 80, padding: 16, gap: 12 }}>
                <View className="rounded-full bg-lime items-center justify-center" style={{ width: 44, height: 44, flexShrink: 0 }}><Feather name={dashboardIcon(selectedCircle?.icon ?? 'community')} size={18} color={colors.dark} /></View>
                <View className="flex-1"><Text className="font-heading-bold text-white text-[12px]">{selectedCircle?.name ?? 'Choose a Circle'}</Text><Text className="font-body text-muted-text" style={{ fontSize: 14, lineHeight: 22, marginTop: 5 }}>{selectedCircle?.description ?? (selectedCircle?.visibility === 'private' ? 'Private Circle' : 'Select where to share')}</Text></View>
                <Feather name={circlePickerOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.tertiaryText} />
              </Pressable>
              {circlePickerOpen ? <View className="rounded-[20px] border border-track bg-surface overflow-hidden">{memberCircles.map((circle) => <Pressable key={circle.id} onPress={() => { setCircleId(circle.id); setCirclePickerOpen(false); setError(null); }} disabled={submissionUncertain} accessibilityRole="button" accessibilityState={{ selected: circleId === circle.id, disabled: submissionUncertain }} className={`flex-row items-center border-b border-track ${circle.id === circleId ? 'bg-lime/[0.06]' : ''}`} style={{ minHeight: 64, padding: 16, gap: 12 }}><View className="h-[34px] w-[34px] shrink-0 rounded-full bg-lime items-center justify-center"><Feather name={dashboardIcon(circle.icon ?? 'community')} size={16} color={colors.dark} /></View><View className="flex-1"><Text className="font-heading-bold text-white text-[12px] uppercase">{circle.name}{circle.visibility === 'private' ? ' · Private' : ''}</Text>{circle.description ? <Text className="font-body text-muted-text" style={{ fontSize: 14, lineHeight: 22, marginTop: 5 }}>{circle.description}</Text> : null}</View>{circle.id === circleId ? <Feather name="check" size={16} color={colors.lime} /> : null}</Pressable>)}</View> : null}
            </>}
          </View> : null}
          <View className="gap-sm">
            <Text className="font-heading-bold text-lime text-[10px] uppercase">Topic</Text>
            <View className="flex-row flex-wrap rounded-[16px] bg-surface" style={{ padding: 6, gap: 6 }}>
              {TAGS.map((option) => <Pressable key={option} onPress={() => { setTag(option); setError(null); }} disabled={submissionUncertain} accessibilityRole="button" accessibilityState={{ selected: tag === option, disabled: submissionUncertain }} className={`rounded-[12px] items-center justify-center ${tag === option ? 'bg-lime' : 'bg-surface-raised'}`} style={{ flexGrow: 1, minHeight: 44, paddingHorizontal: 10, paddingVertical: 10 }}><Text className={`font-heading-bold uppercase ${tag === option ? 'text-dark' : 'text-white/70'}`} style={{ fontSize: 12, lineHeight: 18, textAlign: 'center' }}>{communityTagLabel(option)}</Text></Pressable>)}
            </View>
          </View>
          <MultilineTextInput value={body} editable={!submissionUncertain} onChangeText={(value) => { setBody(value); setError(null); }} autoFocus textAlignVertical="top" placeholder="Share something with the community…" placeholderTextColor={colors.tertiaryText} className="rounded-[20px] border border-track bg-surface font-body text-white" style={{ minHeight: 180, paddingHorizontal: 16, paddingVertical: 16, fontSize: 16, lineHeight: 24 }} />
          <View className="flex-row items-center justify-between rounded-[20px] bg-surface" style={{ minHeight: 88, padding: 16, gap: 12 }}>
            <View className="flex-1" style={{ minWidth: 0, gap: 4 }}><Text className="font-heading-bold text-white text-[13px] uppercase">Post anonymously</Text><Text className="font-body text-muted-text" style={{ fontSize: 14, lineHeight: 22, marginTop: 5 }}>Your name and account will not appear on the post.</Text></View>
            <Switch value={anonymous} disabled={submissionUncertain} onValueChange={(value) => { setAnonymous(value); setError(null); }} accessibilityLabel="Post anonymously" trackColor={{ false: colors.track, true: colors.lime }} ios_backgroundColor={colors.track} thumbColor={Platform.OS === 'android' ? (anonymous ? colors.dark : colors.textSecondary) : undefined} />
          </View>
          <View className="gap-sm">
            <InlineFormError modalTitle="Community post" message={isOffline ? null : error} />
            {submissionUncertain && !safeToRetry ? <LimeButton label="Check post status" loadingLabel="Checking…" onPress={() => void checkPostStatus()} loading={saving} disabled={isOffline} /> : null}
            <LimeButton label={user ? safeToRetry ? 'Try again' : 'Start a Post' : 'Log in to post'} loadingLabel="Please wait…" onPress={() => void submit()} loading={saving} disabled={Boolean(user) && (published || !body.trim() || (Boolean(route.params?.circleId) && !circleId) || (submissionUncertain && !safeToRetry))} />
          </View>
        </>
      </ScrollView>
      {isFocused && published ? (
        <MessageModal success title="Post published" message="Your post has been shared with the community."
          dismissLabel="Done" onDismissed={() => { setPublished(false); navigation.goBack(); }} />
      ) : null}
    </SafeAreaView>
  );
}

function resolveDisplayName(profileName: string | null, user: ReturnType<typeof useAuth>['user']) {
  if (profileName?.trim()) return profileName.trim();
  const meta = user?.user_metadata as Record<string, unknown> | undefined;
  for (const value of [meta?.display_name, meta?.full_name]) if (typeof value === 'string' && value.trim()) return value.trim();
  return user?.email?.split('@')[0]?.trim() || 'Member';
}

function initialsFromDisplayName(name: string, email?: string | null) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${[...parts[0]][0] ?? ''}${[...parts[1]][0] ?? ''}`.toUpperCase();
  const compact = name.replace(/\s+/g, '');
  if (compact.length >= 2 && name !== 'Member') return [...compact].slice(0, 2).join('').toUpperCase();
  const local = email?.split('@')[0]?.replace(/[^a-zA-Z0-9]/g, '') ?? '';
  return local.length >= 2 ? local.slice(0, 2).toUpperCase() : '?';
}

function isTransportFailure(error: { code?: string; message?: string }) {
  const message = (error.message ?? '').toLowerCase();
  return ['FETCH_ERROR', 'NETWORK_ERROR', 'TIMEOUT'].includes(error.code ?? '')
    || ['network request failed', 'failed to fetch', 'fetch failed', 'timed out', 'timeout', 'connection reset', 'aborted'].some((part) => message.includes(part));
}
