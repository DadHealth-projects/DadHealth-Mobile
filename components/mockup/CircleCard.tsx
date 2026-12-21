import React, { memo } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { colors } from '../../theme';

type CircleCardProps = {
  id: string;
  leading: React.ReactNode;
  name: string;
  description: string | null;
  membersCount?: number | null;
  joined: boolean;
  visibility?: 'public' | 'private';
  onOpen: (id: string) => void;
};

function CircleCard({ id, leading, name, description, membersCount, joined, visibility = 'public', onOpen }: CircleCardProps) {

  return (
    <Pressable
      onPress={() => onOpen(id)}
      style={{ width: '100%', padding: 20, gap: 14 }}
      accessibilityRole="button"
      accessibilityLabel={`Open ${name} Circle`}
      className="flex-col rounded-[24px] bg-surface border border-track active:opacity-75"
    >
      <View className="flex-row items-center" style={{ gap: 14 }}>
        <View className="rounded-full bg-lime items-center justify-center" style={{ width: 48, height: 48, flexShrink: 0 }}>
  {leading}
</View>
        <View className="flex-1" style={{ minWidth: 0, gap: 5 }}>
          <Text className="font-heading-bold text-white uppercase" style={{ fontSize: 18, lineHeight: 24 }}>{name}</Text>
          {visibility === 'private' ? <Text className="font-heading-bold text-tertiary-text uppercase" style={{ fontSize: 11, lineHeight: 16 }}>Private</Text> : null}
        </View>
        <Feather name="chevron-right" size={20} color={colors.lime} />
      </View>
      {description ? <Text className="font-body text-muted-text" style={{ fontSize: 14, lineHeight: 22 }}>{description}</Text> : null}
      {membersCount !== undefined && (
        <View className="flex-row flex-wrap items-center border-t border-track" style={{ paddingTop: 12, gap: 12 }}>
          <Text className="font-heading-bold text-tertiary-text text-[11px] tracking-[0.5px] uppercase">{membersCount ?? 0} {(membersCount ?? 0) === 1 ? 'dad' : 'dads'}</Text>
          {joined ? <Text className="font-heading-bold text-lime uppercase" style={{ fontSize: 11, lineHeight: 16 }}>Joined ✓</Text> : null}
        </View>
      )}
    </Pressable>
  );
}

export default memo(CircleCard);
