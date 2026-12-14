import React from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';

import SkeletonBlock from './SkeletonBlock';

/** Loading state for the public (logged-out) Home, mirroring its Rings section order. */
export default function PublicHomeSkeleton() {
  const { width } = useWindowDimensions();
  const ringSize = Math.round(Math.min(200, Math.max(140, width * 0.42)));
  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      scrollEnabled={false}
      contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, gap: 16 }}
    >
      {/* Header: menu, wordmark, account */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <SkeletonBlock width={44} height={44} radius={22} />
        <SkeletonBlock width={140} height={26} />
        <SkeletonBlock width={44} height={44} radius={22} />
      </View>

      {/* Hero copy */}
      <SkeletonBlock width="40%" height={14} />
      <SkeletonBlock width="80%" height={72} />

      {/* Rings and pillar tiles */}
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

      {/* Check-in and join cards */}
      <SkeletonBlock height={130} radius={24} />
      <SkeletonBlock height={190} radius={24} />
    </ScrollView>
  );
}
