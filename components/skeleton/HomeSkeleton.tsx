import React from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';

import SkeletonBlock from './SkeletonBlock';

/** First-load placeholder shaped like the Rings Today layout (greeting, rings, tiles, cards). */
export default function HomeSkeleton() {
  const { width } = useWindowDimensions();
  const ringSize = Math.round(Math.min(200, Math.max(140, width * 0.42)));
  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      scrollEnabled={false}
      contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, gap: 16 }}
    >
      <SkeletonBlock width="78%" height={36} />
      <View style={{ alignItems: 'center', paddingVertical: 8 }}>
        <SkeletonBlock width={ringSize} height={ringSize} radius={ringSize / 2} />
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {[0, 1, 2].map((key) => (
          <View key={key} style={{ flex: 1 }}>
            <SkeletonBlock height={76} radius={20} />
          </View>
        ))}
      </View>
      <SkeletonBlock height={140} radius={24} />
      <SkeletonBlock height={180} radius={24} />
    </ScrollView>
  );
}
