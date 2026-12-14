import React, { useEffect, useRef } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  View,
} from 'react-native';

type Props = {
  color: string;
  compact?: boolean;
};

export default function ButtonLoadingLine({ color, compact = false }: Props) {
  const trackWidth = compact ? 24 : 48;
  const segmentWidth = compact ? 9 : 18;
  const offset = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let mounted = true;
    let preferenceChanged = false;
    let animation: Animated.CompositeAnimation | undefined;

    const update = (reduceMotion: boolean) => {
      if (!mounted) return;

      animation?.stop();
      offset.setValue(0);

      if (reduceMotion) return;

      animation = Animated.loop(
        Animated.sequence([
          Animated.timing(offset, {
            toValue: trackWidth - segmentWidth,
            duration: 650,
            easing: Easing.inOut(Easing.quad),
            useNativeDriver: true,
            isInteraction: false,
          }),
          Animated.timing(offset, {
            toValue: 0,
            duration: 650,
            easing: Easing.inOut(Easing.quad),
            useNativeDriver: true,
            isInteraction: false,
          }),
        ])
      );

      animation.start();
    };

    const subscription = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      (enabled) => {
        preferenceChanged = true;
        update(enabled);
      }
    );

    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (!preferenceChanged) update(enabled);
      })
      .catch(() => {});

    return () => {
      mounted = false;
      subscription.remove();
      animation?.stop();
    };
  }, [offset, trackWidth, segmentWidth]);

  return (
    <View
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={{
        position: 'absolute',
        bottom: compact ? 8 : 5,
        left: 0,
        right: 0,
        alignItems: 'center',
        height: 2,
        borderRadius: 1,
        overflow: 'hidden',
      }}
    >
      <View style={{
        width: trackWidth,
        height: 2,
        borderRadius: 1,
        overflow: 'hidden',
      }}>
      <View
        style={{
          position: 'absolute',
          width: trackWidth,
          height: 2,
          backgroundColor: color,
          opacity: 0.18,
        }}
      />
      <Animated.View
        style={{
          width: segmentWidth,
          height: 2,
          borderRadius: 1,
          backgroundColor: color,
          opacity: 0.7,
          transform: [{ translateX: offset }],
        }}
      />
      </View>
    </View>
  );
}
