import React, { memo, useMemo } from 'react';
import { Image, Pressable, Text } from 'react-native';

import { useAuth } from '../contexts/AuthContext';

type AccountButtonProps = {
  onPress: () => void;
  /** Rings header: raised circle; `initial` prefers the greeting name over the email. */
  variant?: 'default' | 'rings';
  initial?: string;
};

function AccountButton({ onPress, variant = 'default', initial: preferredInitial }: AccountButtonProps) {
  const { user, session } = useAuth();
  const avatarUrl = typeof user?.user_metadata?.dadhealth_avatar_url === 'string' ? user.user_metadata.dadhealth_avatar_url : null;

  const initial = useMemo(() => {
    if (!session) return '?';
    if (preferredInitial) return preferredInitial;

    const email = user?.email?.trim();
    if (!email) return 'D';

    return email.charAt(0).toUpperCase();
  }, [preferredInitial, session, user?.email]);
  const rings = variant === 'rings';

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Open account"
      accessibilityHint="Opens your account menu"
      hitSlop={10}
      className={rings
        ? 'h-[44px] w-[44px] rounded-full border border-track bg-surface-raised items-center justify-center active:opacity-80'
        : 'h-[44px] w-[44px] rounded-full border border-lime/30 bg-lime/10 items-center justify-center active:opacity-80'}
    >
      {avatarUrl ? <Image source={{ uri: avatarUrl }} className="h-full w-full rounded-full" resizeMode="cover" /> : (
        <Text allowFontScaling maxFontSizeMultiplier={rings ? 1.3 : undefined} className={rings ? 'font-heading text-lime text-[20px]' : 'font-heading-bold text-lime text-[16px]'}>{initial}</Text>
      )}
    </Pressable>
  );
}

export default memo(AccountButton);
