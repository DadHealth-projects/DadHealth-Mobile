import CommunityActionsMenu from './CommunityActionsMenu';
import React from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';

import CommunityAuthorAvatar from './CommunityAuthorAvatar';
import type { CommunityFeedPost } from '../../hooks/useCommunityFeed';
import { communityTagLabel } from '../../lib/communityLabels';
import { colors } from '../../theme';

export default function InteractiveFeedPost({ post, liked, saved, owner, busy, showCircleName = true, onLike, onSave, onThread, onDelete }: { post: CommunityFeedPost; liked: boolean; saved: boolean; owner: boolean; busy: boolean; showCircleName?: boolean; onLike: () => void; onSave: () => void; onThread: () => void; onDelete: () => void }) {
  return <View className="rounded-[24px] bg-surface border border-track" style={{ padding: 18, gap: 14 }}><View className="flex-row flex-wrap items-center" style={{ gap: 10 }}><CommunityAuthorAvatar avatarUrl={post.avatar_url} initials={post.author_initials} anonymous={post.anonymous} size="post" /><View className="flex-1" style={{ minWidth: 100, gap: 4 }}><View className="flex-row flex-wrap items-center" style={{ gap: 6 }}><Text className="font-heading-bold text-white text-[14px]">{post.official ? 'Dad Health' : post.author_name}</Text>{post.official ? <Text accessibilityLabel="Official Dad Health account" className="font-heading-bold text-lime text-[12px] uppercase">Official</Text> : null}{post.anonymous ? <Text className="font-heading-bold text-tertiary-text text-[11px] uppercase">Anon</Text> : null}</View><Text className="font-body text-tertiary-text text-[12px] leading-[16px] uppercase">{post.author_meta}{formatTime(post.created_at)}</Text></View>{showCircleName && post.circle_name ? (
  <View className="rounded-full bg-lime" style={{ paddingHorizontal: 10, paddingVertical: 6, maxWidth: "100%" }}>
    <Text className="font-heading-bold text-dark uppercase" style={{ fontSize: 10, lineHeight: 15 }}>
      {post.circle_name}
    </Text>
  </View>
) : null}

{post.tag ? (
  <View className="rounded-full bg-lime" style={{ paddingHorizontal: 10, paddingVertical: 6 }}>
    <Text className="font-heading-bold text-dark uppercase" style={{ fontSize: 10, lineHeight: 15 }}>
      {communityTagLabel(post.tag)}
    </Text>
  </View>
) : null}<CommunityActionsMenu target={{ kind: 'post', id: post.id }} own={owner || Boolean(post.removed)} />{owner ? <Pressable onPress={() => Alert.alert('Delete post?', 'This post and its replies will be permanently removed.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: onDelete }])} disabled={busy} accessibilityLabel="Delete post" className="h-[44px] w-[44px] items-center justify-center"><Feather name="trash-2" size={16} color="#FCA5A5" /></Pressable> : null}</View><Pressable onPress={onThread} accessibilityRole="button" accessibilityLabel={`Open post by ${post.author_name}`} className="active:opacity-75"><Text className="font-body text-white" style={{ fontSize: 15, lineHeight: 24 }}>{post.content}</Text></Pressable><View className="flex-row flex-wrap items-center border-t border-track" style={{ paddingTop: 6, gap: 18 }}><Action icon="heart" label={String(post.likes_count)} active={liked} disabled={busy} onPress={onLike} /><Action icon="message-circle" label={String(post.replies_count)} onPress={onThread} /><Action icon="bookmark" label={saved ? 'Saved' : 'Save'} active={saved} disabled={busy} onPress={onSave} /></View></View>;
}function Action({ icon, label, active = false, disabled = false, onPress }: { icon: React.ComponentProps<typeof Feather>['name']; label: string; active?: boolean; disabled?: boolean; onPress: () => void }) { return <Pressable onPress={onPress} disabled={disabled} className="flex-row items-center" style={{ minHeight: 44, gap: 6, paddingHorizontal: 4 }}><Feather name={icon} size={16} color={active ? colors.lime : colors.tertiaryText} /><Text className={`font-heading-bold text-[12px] uppercase ${active ? 'text-lime' : disabled ? 'text-white/65' : 'text-tertiary-text'}`}>{label}</Text></Pressable>; }
function formatTime(value: string) { const date = new Date(value); return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); }
