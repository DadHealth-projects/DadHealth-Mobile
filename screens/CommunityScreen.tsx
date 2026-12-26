import GuestCommunity from './guest/GuestCommunity';
import DashboardSectionHeading from '../components/dashboard/DashboardSectionHeading';
import { communityRevision, reconcileCommunityVisibility, subscribeCommunityModeration } from '../lib/communityModeration';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useNavigation, type NavigationProp } from '@react-navigation/native';

import CircleCard from '../components/mockup/CircleCard';
import type { DashboardSection } from '../components/AccountSheet';
import FadeInView from '../components/FadeInView';
import ScreenErrorNotice from '../components/ScreenErrorNotice';
import PillarScreen from '../components/PillarScreen';
import PillarSkeleton from '../components/skeleton/PillarSkeleton';
import SectionHeader from '../components/dashboard/SectionHeader';
import { useAuth } from '../contexts/AuthContext';
import { useNetworkStatus } from '../contexts/NetworkContext';
import { useDashboard } from '../hooks/useDashboard';
import { dashboardIcon } from '../lib/dashboardIcons';
import { supabase } from '../lib/supabase';
import { useCommunityFeed } from '../hooks/useCommunityFeed';
import { useCommunityPresence } from '../hooks/useCommunityPresence';
import { communityTagLabel } from '../lib/communityLabels';
import OfficialAuthorName from '../components/community/OfficialAuthorName';
import CommunityAuthorAvatar from '../components/community/CommunityAuthorAvatar';
import CommunityActionsMenu from '../components/community/CommunityActionsMenu';
import { loadCommunityAuthorAvatars, loadCommunityOfficialAuthors } from '../lib/communityAuthorAvatars';
import { colors } from '../theme';
import type { AppStackParamList } from '../navigation/AppNavigator';

/**
 * Squad tab — the web dashboard COMMUNITY screen's features
 * (`dashboardPreview/CommunityScreen.tsx`: recent posts, dad circles) in
 * the approved full-width Circle layout.
 */
export default function CommunityScreen({
  dashboardSection,
  onSelectDashboardSection,
}: {
  dashboardSection?: DashboardSection;
  onSelectDashboardSection?: (section: DashboardSection) => void;
} = {}) {
  const { user } = useAuth();
  const { isOffline } = useNetworkStatus();
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  const { data, loading, error, refresh } = useDashboard(user?.id);
  const feed = useCommunityFeed(user?.id);
  const onlinePresence = useCommunityPresence(user?.id);
  const [communityCircles, setCommunityCircles] = useState<Array<{ id: string; icon: string | null; name: string; description: string | null; members_count: number | null; visibility: 'public' | 'private'; joined: boolean }>>([]);
  const [circlesLoading, setCirclesLoading] = useState(true);
  const [circleError, setCircleError] = useState<string | null>(null);
  const [liveSessions, setLiveSessions] = useState<Array<{ id: string; title: string; starts_at: string | null; host_name: string | null; summary: string | null }>>([]);
  const [liveSessionsLoading, setLiveSessionsLoading] = useState(true);
  const [liveSessionsError, setLiveSessionsError] = useState<string | null>(null);
  const [trendingTags, setTrendingTags] = useState<Array<{ tag: string; count: number }>>([]);
  const [trendingCirclePosts, setTrendingCirclePosts] = useState<Array<{ own?: boolean; ownershipKnown?: boolean; official?: boolean; circle_id: string; circle_name: string; post_id: string; content: string; tag: string; anonymous: boolean; author_name: string; author_initials: string; avatar_url: string | null }>>([]);
  const [trendingCircleLoading, setTrendingCircleLoading] = useState(true);
  const [trendingLoading, setTrendingLoading] = useState(true);
  const [trendingError, setTrendingError] = useState<string | null>(null);
  const [trendingCircleLoadError, setTrendingCircleError] = useState<string | null>(null);
  const trendingCircleError = trendingCirclePosts.length === 0 ? trendingCircleLoadError : null;
  const refreshInFlight = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const hasUser = Boolean(user?.id);
  const currentOwner = useRef(user?.id); currentOwner.current = user?.id;
  const trendingSequence = useRef(0);
  const loadCircles = useCallback(async (silent = false) => {
    if (!silent) setCirclesLoading(true);
    setCircleError(null);
    if (isOffline) { if (!silent) setCirclesLoading(false); return; }
    try {
      const [circleResult, membershipResult] = await Promise.all([
        supabase.from('circles').select('id,icon,name,description,members_count,visibility'),
        user?.id ? supabase.from('user_circles').select('circle_id').eq('user_id', user.id) : Promise.resolve({ data: [], error: null }),
      ]);
      if (circleResult.error || membershipResult.error) setCircleError('We could not load Dad Circles. Please try again.');
      else {
        const joinedIds = new Set((membershipResult.data ?? []).map((row: { circle_id: string }) => row.circle_id));
        setCommunityCircles((circleResult.data ?? []).map((circle) => ({ id: String(circle.id), icon: typeof circle.icon === 'string' ? circle.icon : null, name: String(circle.name), description: typeof circle.description === 'string' ? circle.description : null, members_count: typeof circle.members_count === 'number' ? circle.members_count : null, visibility: circle.visibility === 'private' ? 'private' : 'public', joined: joinedIds.has(String(circle.id)) })));
      }
    } catch {
      setCircleError('We could not load Dad Circles. Please try again.');
    } finally { if (!silent) setCirclesLoading(false); }
  }, [isOffline, user?.id]);

  const loadLiveSessions = useCallback(async () => {
    setLiveSessionsLoading(true);
    setLiveSessionsError(null);
    if (isOffline) {
      setLiveSessionsLoading(false);
      return;
    }
    try {
      const { data: sessions, error: sessionsError } = await supabase
        .from('live_sessions')
        .select('id,title,starts_at,host_name,summary')
        .order('starts_at', { ascending: true })
        .limit(10);
      if (sessionsError && ['42P01', 'PGRST205'].includes(sessionsError.code ?? '')) setLiveSessions([]);
      else if (sessionsError) setLiveSessionsError('We could not load live sessions. Please try again.');
      else setLiveSessions((sessions ?? []).map((session) => ({ id: String(session.id), title: String(session.title), starts_at: typeof session.starts_at === 'string' ? session.starts_at : null, host_name: typeof session.host_name === 'string' ? session.host_name : null, summary: typeof session.summary === 'string' ? session.summary : null })));
    } catch {
      setLiveSessionsError('We could not load live sessions. Please try again.');
    } finally { setLiveSessionsLoading(false); }
  }, [isOffline]);

  const loadTrending = useCallback(async () => {
    if (isOffline) return;
    setTrendingLoading(true);
    setTrendingError(null);
    try {
      const { data: trends, error: trendError } = await supabase.rpc('trending_post_tags', { limit_n: 5 });
      if (trendError || !Array.isArray(trends)) {
        setTrendingError('We could not load trending topics. Please try again.');
        return;
      }
      setTrendingTags(trends.slice(0, 5).map((trend: { tag: unknown; count: unknown }) => ({ tag: communityTagLabel(`#${String(trend.tag).replace(/^#/, '')}`), count: Number(trend.count) || 0 })).sort((first, second) => second.count - first.count));
    } catch {
      setTrendingError('We could not load trending topics. Please try again.');
    } finally { setTrendingLoading(false); }
  }, [isOffline]);

  const loadTrendingCirclePosts = useCallback(async () => {
    const request = ++trendingSequence.current;
    const acceptedOwner = user?.id;
    const revision = communityRevision(acceptedOwner);
    const valid = () => currentOwner.current === acceptedOwner && request === trendingSequence.current && revision === communityRevision(acceptedOwner);
    setTrendingCircleLoading(true);
    setTrendingCircleError(null);
    if (isOffline) { setTrendingCircleLoading(false); return; }
    try {
      await reconcileCommunityVisibility(acceptedOwner);
      if (!valid()) return;

      const { data: rows, error: trendingError } = await supabase.rpc('get_trending_circle_posts');
      if (!valid()) return;
      if (!trendingError && Array.isArray(rows)) {
        const topRows = rows.slice(0, 4) as Array<{ circle_id: unknown; circle_name: unknown; post_id: unknown; content: unknown; tag: unknown; anonymous: unknown; author_name: unknown; author_initials: unknown }>;
        const [avatarUrls, officialIds, namedOwnership, anonymousOwnership] = await Promise.all([loadCommunityAuthorAvatars(topRows.map((row) => ({
          contribution_id: String(row.post_id), kind: 'post' as const, anonymous: row.anonymous === true,
        }))), loadCommunityOfficialAuthors(topRows.map(row => String(row.post_id))),
          acceptedOwner ? supabase.from('posts').select('id').eq('user_id', acceptedOwner).in('id', topRows.map(row => String(row.post_id))) : Promise.resolve({ data: [], error: null }),
          acceptedOwner ? supabase.from('anonymous_post_owners').select('post_id').eq('user_id', acceptedOwner).in('post_id', topRows.map(row => String(row.post_id))) : Promise.resolve({ data: [], error: null }),
        ]);
        if (!valid()) return;
        setTrendingCirclePosts(topRows.map((row) => {
          const postId = String(row.post_id);
          const anonymous = row.anonymous === true;
          return {
            ownershipKnown: !namedOwnership.error && !anonymousOwnership.error,
            own: (namedOwnership.data ?? []).some(row => row.id === postId) || (anonymousOwnership.data ?? []).some(row => row.post_id === postId),
            official: officialIds.has(postId) && !anonymous, circle_id: String(row.circle_id), circle_name: String(row.circle_name), post_id: postId,
            content: String(row.content), tag: String(row.tag), anonymous,
            author_name: anonymous ? 'Anonymous' : String(row.author_name ?? 'Member'),
            author_initials: anonymous ? 'A' : String(row.author_initials ?? '?').slice(0, 2).toUpperCase(),
            avatar_url: anonymous ? null : avatarUrls.get(postId) ?? null,
          };
        }));
      } else setTrendingCircleError('We could not load trending Circle posts. Please try again.');
    } catch {
      if (!valid()) return;
      setTrendingCircleError('We could not load trending Circle posts. Please try again.');
    } finally { if (valid()) setTrendingCircleLoading(false); }
  }, [isOffline, user?.id]);

  useEffect(() => subscribeCommunityModeration((owner, ready) => {
    if (owner !== user?.id) return;
    if (ready) { void loadTrendingCirclePosts(); return; }
    trendingSequence.current++; setTrendingCirclePosts([]);
  }), [user?.id, loadTrendingCirclePosts]);
  useEffect(() => { trendingSequence.current++; setTrendingCirclePosts([]); }, [user?.id]);

  const onRefresh = useCallback(async () => {
    if (refreshInFlight.current) return;
    refreshInFlight.current = true;
    setRefreshing(true);
    try {
      await Promise.all([refresh(), loadCircles(), feed.refresh(), loadLiveSessions(), loadTrending(), loadTrendingCirclePosts()]);
    } catch {
      // Section loaders keep their own retryable errors; one failure must not hide the others.
    } finally {
      refreshInFlight.current = false;
      setRefreshing(false);
    }
  }, [feed.refresh, loadCircles, loadLiveSessions, loadTrending, loadTrendingCirclePosts, refresh]);
  useEffect(() => {
    if (feed.membershipEventVersion === 0) return;
    setTrendingCirclePosts([]);
    void Promise.all([loadCircles(true), loadTrendingCirclePosts()]);
  }, [feed.membershipEventVersion, loadCircles, loadTrendingCirclePosts]);

  useEffect(() => {
    if (!isOffline) return;
    const counts = new Map<string, number>();
    feed.posts.forEach((post) => {
      if (post.tag) {
        const tag = communityTagLabel(`#${post.tag.replace(/^#/, '')}`);
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    });
    setTrendingTags([...counts.entries()].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count).slice(0, 5));
    setTrendingLoading(false);
    setTrendingError(null);
  }, [feed.posts, isOffline]);

  useFocusEffect(useCallback(() => {
    void Promise.all([loadTrending(), loadTrendingCirclePosts()]);
    return undefined;
  }, [loadTrending, loadTrendingCirclePosts]));

  useEffect(() => { void loadCircles(); }, [loadCircles]);
  useEffect(() => { void loadLiveSessions(); }, [loadLiveSessions]);

  if (!hasUser) {
    return <GuestCommunity loading={circlesLoading} circles={communityCircles} offline={isOffline} error={circleError} retry={() => void loadCircles()} />;
  }

  return (
    <PillarScreen
      loading={loading && !data && !isOffline && feed.posts.length === 0}
      skeleton={<PillarSkeleton cards={3} />}
      refreshing={refreshing}
      onRefresh={hasUser ? onRefresh : undefined}
      error={data || isOffline || feed.posts.length > 0 ? null : error}
      errorMessage="We couldn't bring in your community feed and dad connections. Try again in a moment."
      dashboardSection={dashboardSection}
      ringsActions
      onSelectDashboardSection={onSelectDashboardSection}
    >
      <ScreenErrorNotice message={feed.error &&
        feed.error !== 'We could not load the Community feed. Please try again.' &&
        feed.error !== 'We could not load all Community activity. Please try again.' ? feed.error : null} />
      {feed.error &&
        feed.error !== 'We could not load the Community feed. Please try again.' &&
        feed.error !== 'We could not load all Community activity. Please try again.' ? <RetryRow onPress={() => void feed.refresh()} /> : null}
      <FadeInView>
        <DashboardSectionHeading title="Community" subtitle="Find dads going through the same chapter as you." data={data} signedIn={Boolean(user?.id)}
          titleRight={hasUser ? (
            <View className="ml-auto flex-row items-center gap-xs">
              <View className="h-[7px] w-[7px] rounded-full bg-lime" />
              <Text className="font-heading-bold text-lime text-[12px] uppercase">
                {onlinePresence.status === 'available'
                  ? `${onlinePresence.count} ${onlinePresence.count === 1 ? 'member' : 'members'} online`
                  : onlinePresence.status === 'loading' ? 'Members online' : 'Online count unavailable'}
              </Text>
            </View>
          ) : null}
        />
      </FadeInView>

      <FadeInView delay={90}>
        <SectionHeader title="Your Dad Circles" />
        <Text className="font-body text-muted-text" style={{ fontSize: 14, lineHeight: 22, marginTop: 8, marginBottom: 16 }}>
          Your Dad Circles — find dads going through the same chapter as you
        </Text>
        {communityCircles.length === 0 ? <ScreenErrorNotice message={circleError} /> : null}
        {!isOffline && communityCircles.length === 0 && circleError ? <RetryRow onPress={() => void loadCircles()} /> : null}
        {circlesLoading && communityCircles.length === 0 ? (
          <View className="gap-sm">{[0, 1, 2, 3].map((item) => <View key={item} className="rounded-[24px] bg-surface" style={{ height: 150 }} />)}</View>
        ) : communityCircles.length === 0 && (circleError || isOffline) ? null : communityCircles.length === 0 ? (
          <Text className="font-body text-muted-text text-[14px]">No circles yet</Text>
        ) : (
          <View style={{ gap: 14 }}>
            {communityCircles.map((circle) => (
              <CircleCard

                key={circle.id}
                id={circle.id}
                leading={
                  <Feather
                    name={dashboardIcon(circle.icon ?? 'community')}
                    size={18}
                    color={colors.dark}
                  />
                }
                name={circle.name}
                description={circle.description}
                membersCount={circle.members_count}
                joined={circle.joined}
                visibility={circle.visibility}
                onOpen={(circleId) => navigation.navigate('CommunityFeed', { circleId })}
              />
            ))}
          </View>
        )}
      </FadeInView>

      <FadeInView delay={105}>
        <Pressable onPress={() => navigation.navigate('CommunityFeed')} accessibilityRole="button" accessibilityLabel="Open Community Conversations" className="flex-row items-center rounded-[24px] border border-olive-tint bg-surface active:opacity-75" style={{ minHeight: 104, padding: 20, gap: 14 }}>
          <View className="rounded-full bg-lime items-center justify-center" style={{ width: 48, height: 48, flexShrink: 0 }}><Feather name="message-circle" size={20} color={colors.dark} /></View>
          <View className="flex-1" style={{ minWidth: 0, gap: 6 }}><Text className="font-heading-bold text-white uppercase" style={{ fontSize: 17, lineHeight: 23 }}>Community Conversations</Text><Text className="font-body text-muted-text" style={{ fontSize: 14, lineHeight: 22 }}>Read and share with the whole community</Text></View>
          <Feather name="chevron-right" size={18} color={colors.lime} />
        </Pressable>
      </FadeInView>

      <FadeInView delay={120}>
        <View className="rounded-[24px] bg-surface" style={{ padding: 20, gap: 14 }}>
        <SectionHeader title="Live sessions" className="mb-md" />
        {liveSessions.length === 0 ? <ScreenErrorNotice message={liveSessionsError} /> : null}
        {!isOffline && liveSessions.length === 0 && liveSessionsError ? <RetryRow onPress={() => void loadLiveSessions()} /> : null}
        {liveSessionsLoading && liveSessions.length === 0 ? <View className="gap-sm"><View className="h-[54px] border-y border-border bg-white/[0.02]" /><View className="h-[54px] border-b border-border bg-white/[0.02]" /></View> : liveSessions.length === 0 && (liveSessionsError || isOffline) ? null : liveSessions.length === 0 ? <Text className="font-body text-muted-text text-[14px]">No live sessions are scheduled yet.</Text> : <View>{liveSessions.map((session) => <View key={session.id} className="border-b border-track" style={{ paddingVertical: 14, gap: 8 }}><Text className="font-heading-bold text-lime text-[14px] uppercase">{session.title}</Text><Text className="font-body text-tertiary-text text-[12px] leading-[18px]">{session.host_name ? `Host: ${session.host_name}` : 'Host TBD'}{session.starts_at ? ` · ${new Date(session.starts_at).toLocaleString()}` : ''}</Text>{session.summary ? <Text className="font-body text-muted-text" style={{ fontSize: 14, lineHeight: 22 }}>{session.summary}</Text> : null}</View>)}</View>}
        </View>
      </FadeInView>

      <FadeInView delay={140}>
        <View className="rounded-[24px] bg-surface" style={{ padding: 20, gap: 14 }}>
        <SectionHeader title="Trending in Dad Circles" className="mb-md" />
        <ScreenErrorNotice message={trendingCircleError} />
        {!isOffline && trendingCircleError ? <RetryRow onPress={() => void loadTrendingCirclePosts()} /> : null}
        {trendingCircleLoading && trendingCirclePosts.length === 0 ? <View className="gap-sm"><View className="h-[72px] border-b border-border bg-white/[0.02]" /><View className="h-[72px] border-b border-border bg-white/[0.02]" /></View> : trendingCircleError || (isOffline && trendingCirclePosts.length === 0) ? null : trendingCirclePosts.length === 0 ? <Text className="font-body text-muted-text text-[14px]">No trending Circle posts yet.</Text> : <View style={{ gap: 12 }}>{trendingCirclePosts.slice(0, 2).map((post) => (
          <Pressable key={post.post_id} onPress={() => navigation.navigate('CommunityPostThread', { postId: post.post_id })} accessibilityRole="button" accessibilityLabel={`Open trending post from ${post.circle_name}`} className="rounded-[16px] bg-surface-raised active:opacity-75" style={{ padding: 16, gap: 12 }}>
            <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
              <Text className="flex-1 font-heading-bold text-lime uppercase" style={{ minWidth: 0, fontSize: 12, lineHeight: 18 }}>{post.circle_name}</Text>
              <View className="rounded-full bg-lime" style={{ paddingHorizontal: 10, paddingVertical: 6 }}>
                <Text className="font-heading-bold text-dark uppercase" style={{ fontSize: 10, lineHeight: 15 }}>{communityTagLabel(post.tag)}</Text>
              </View>
              {post.ownershipKnown ? <CommunityActionsMenu target={{ kind: 'post', id: post.post_id }} own={post.own} /> : null}
            </View>
            <View className="flex-row items-center gap-sm">
              <CommunityAuthorAvatar avatarUrl={post.avatar_url} initials={post.author_initials} anonymous={post.anonymous} size="comment" />
              {post.official && !post.anonymous ? <OfficialAuthorName /> : <Text className="font-heading-bold text-white text-[11px]">{post.author_name}</Text>}
            </View>
            <Text numberOfLines={2} className="font-body text-white" style={{ fontSize: 14, lineHeight: 22 }}>{post.content}</Text>
            <View className="flex-row items-center justify-between">
              {(() => {
                const engagement = feed.posts.find((feedPost) => feedPost.id === post.post_id);
                return engagement ? (
                  <View className="flex-row items-center gap-md">
                    <View className="flex-row items-center gap-xs"><Feather name="heart" size={13} color={colors.tertiaryText} /><Text className="font-body text-tertiary-text text-[12px]">{engagement.likes_count}</Text></View>
                    <View className="flex-row items-center gap-xs"><Feather name="message-circle" size={13} color={colors.tertiaryText} /><Text className="font-body text-tertiary-text text-[12px]">{engagement.replies_count}</Text></View>
                  </View>
                ) : <View />;
              })()}
              <Feather name="chevron-right" size={16} color={colors.lime} />
            </View>
          </Pressable>
        ))}
          {trendingCirclePosts[0]?.circle_id ? (
            <Pressable
              onPress={() => navigation.navigate('CommunityFeed', {
                circleId: trendingCirclePosts[0].circle_id
              })}
              accessibilityRole="button"
              accessibilityLabel={`View more posts in ${trendingCirclePosts[0].circle_name}`}
              className="flex-row items-center justify-center active:opacity-75"
              style={{
                minHeight: 44,
                paddingVertical: 10,
                gap: 8
              }}
            >
              <Text
                className="font-heading-bold text-muted-text uppercase"
                style={{
                  fontSize: 13,
                  lineHeight: 19,
                  letterSpacing: 2
                }}
              >
                View more posts
              </Text>
              <Feather
                name="chevron-right"
                size={15}
                color={colors.tertiaryText}
              />
            </Pressable>
          ) : null}
        </View>}
        </View>
      </FadeInView>

      <FadeInView delay={160}>
        <View className="rounded-[24px] bg-surface" style={{ padding: 20, gap: 14 }}>
        <SectionHeader title="Trending topics" className="mb-md" />
        {trendingTags.length === 0 ? <ScreenErrorNotice message={trendingError} /> : null}
        {!isOffline && trendingTags.length === 0 && trendingError ? <RetryRow onPress={() => void loadTrending()} /> : null}
        {trendingLoading && trendingTags.length === 0 ? <View className="gap-sm"><View className="h-[42px] border-y border-border bg-white/[0.02]" /><View className="h-[42px] border-b border-border bg-white/[0.02]" /></View> : trendingTags.length === 0 && (trendingError || isOffline) ? null : trendingTags.length === 0 ? <Text className="font-body text-muted-text text-[14px]">No trending tags yet.</Text> : <View>{trendingTags.map((trend) => <View key={trend.tag} className="flex-row items-center justify-between border-b border-track" style={{ minHeight: 48, paddingVertical: 12, gap: 12 }}><Text className="flex-1 font-heading-bold text-lime" style={{ fontSize: 14, lineHeight: 20 }}>{trend.tag}</Text><Text className="font-heading-bold text-tertiary-text text-[12px]">{trend.count}</Text></View>)}</View>}
        </View>
      </FadeInView>
    </PillarScreen>
  );
}

function RetryRow({ onPress }: { onPress: () => void }) {
  return <Pressable onPress={onPress} accessibilityRole="button" className="min-h-[44px] justify-center"><Text className="font-heading-bold text-lime text-[11px] uppercase">Try again</Text></Pressable>;
}
