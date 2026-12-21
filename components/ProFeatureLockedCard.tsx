import React from 'react';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Image, Text, View } from 'react-native';
import type { ImageSourcePropType } from 'react-native';

import ProFeatureIllustration, { type PreviewKind } from './ProFeatureIllustration';
import LimeButton from './LimeButton';
import PillButton from './ui/PillButton';
import { colors } from '../theme';

type Props = {
  eyebrow: string;
  title: string;
  description: string;
  preview?: ImageSourcePropType;
  previewKind?: PreviewKind;
  previewLabel?: string;
  buttonLabel: string;
  onUnlock: () => void;
  rings?: boolean;
};

export default function ProFeatureLockedCard({
  eyebrow,
  title,
  description,
  preview,
  previewKind,
  previewLabel,
  buttonLabel,
  onUnlock,
  rings = true,
}: Props) {
  const Button = rings ? PillButton : LimeButton;

  return (
    <View className={rings
      ? 'rounded-[24px] bg-surface p-[20px]'
      : 'rounded-[16px] border border-lime/40 bg-card p-md'}>
      <View className="flex-row items-start justify-between gap-sm">
        <View className="flex-1">
          <Text className="font-heading-bold text-[10px] text-lime uppercase tracking-label">
            {eyebrow}
          </Text>
          <Text className="font-heading text-[22px] leading-[26px] mt-xs text-white uppercase">
            {title}
          </Text>
        </View>

        <View
          accessible
          accessibilityLabel="Pro feature"
          className="flex-row items-center gap-[5px] rounded-full bg-lime px-sm py-[5px]"
        >
          <MaterialCommunityIcons
            name="crown"
            size={12}
            color={colors.dark}
          />
          <Text className="font-heading-bold text-[10px] uppercase text-dark">
            Pro
          </Text>
        </View>
      </View>

      <Text className="font-body text-[16px] leading-[22px] mt-md mb-md text-muted-text">
        {description}
      </Text>

      {preview || previewKind ? (
        <View
          className="overflow-hidden rounded-[12px] bg-[#192113]"
          accessible
          accessibilityLabel={previewLabel ?? 'Illustrative locked feature preview'}
          pointerEvents="none"
        >
          {previewKind ? <ProFeatureIllustration kind={previewKind} /> : (
            <Image
              source={preview}
              resizeMode="stretch"
              accessible={false}
              style={{ width: '100%', height: 150 }}
            />
          )}
        </View>
      ) : null}

      <View className="mt-md">
        <Button
          label={buttonLabel}
          accessibilityLabel={buttonLabel.replace(/ →$/, '')}
          onPress={onUnlock}
        />
      </View>
    </View>
  );
}
