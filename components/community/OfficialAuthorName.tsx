import React from 'react';
import { Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { colors } from '../../theme';

export default function OfficialAuthorName() {
  return (
    <View
      accessible
      accessibilityLabel="Dad Health, official account"
      className="flex-row items-center shrink"
      style={{ gap: 5 }}
    >
      <Text className="font-heading-bold text-white text-[14px] shrink">
        Dad Health
      </Text>
      <View
        className="rounded-full bg-lime items-center justify-center"
        style={{ width: 14, height: 14 }}
        accessible={false}
      >
        <Feather name="check" size={11} color={colors.dark} />
      </View>
    </View>
  );
}
