
import React, { memo, useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { ProMoment } from '../lib/proMoments';
import IconButton from './ui/IconButton';
import PillButton from './ui/PillButton';
import SectionLabel from './ui/SectionLabel';

type ProPromptModalProps = {
  visible: boolean;
  moment: ProMoment;
  onUpgrade: () => void;
  onDismiss: () => void;
  onDismissed: () => void;
  lead?: string | null;
};

function ProPromptModal({
  visible,
  moment,
  onUpgrade,
  onDismiss,
  onDismissed,
  lead,
}: ProPromptModalProps) {
  const wasVisible = useRef(false);
  useEffect(() => {
    const dismissed = wasVisible.current && !visible;
    wasVisible.current = visible;
    if (Platform.OS !== 'ios' && dismissed) onDismissed();
  }, [visible, onDismissed]);

  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const sheetTranslateY = useRef(new Animated.Value(60)).current;

  useEffect(() => {
    if (visible) {
      backdropOpacity.setValue(0);
      sheetTranslateY.setValue(60);

      Animated.parallel([
        Animated.timing(backdropOpacity, {
          toValue: 1,
          duration: 220,
          useNativeDriver: true,
        }),
        Animated.timing(sheetTranslateY, {
          toValue: 0,
          duration: 280,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [visible, backdropOpacity, sheetTranslateY]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onDismiss}
      onDismiss={onDismissed}
    >
      <View className="flex-1 justify-end">
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            backgroundColor: 'rgba(0,0,0,0.65)',
            opacity: backdropOpacity,
          }}
        />

        <Pressable
          onPress={onDismiss}
          accessibilityRole="button"
          accessibilityLabel="Dismiss Dad Health Pro"
          className="absolute inset-0"
        />

        <Animated.View
          style={{
            transform: [{ translateY: sheetTranslateY }],
          }}
        >
          <SafeAreaView
            edges={['bottom']}
            className="rounded-t-[28px] border-t border-track bg-surface px-[20px] pt-md"
          >
            <View className="mb-md h-[5px] w-[40px] self-center rounded-full bg-track" />
            <View className="gap-md pb-lg">
              <View className="flex-row items-start justify-between gap-md">
                <View className="flex-1 gap-xs">
                  <SectionLabel>{moment.eyebrow}</SectionLabel>
                  <Text accessibilityRole="header" className="font-heading text-white text-[30px] leading-[33px] uppercase">
                    {moment.heading}
                  </Text>
                </View>

                <IconButton icon="x" onPress={onDismiss} accessibilityLabel="Not now" />
              </View>

              {lead ? (
                <Text className="font-body text-white text-[15px] leading-[21px]">
                  {lead}
                </Text>
              ) : null}

              <Text className="font-body text-subtle text-[15px] leading-[21px]">
                {moment.body}
              </Text>

              <View className="gap-xs pt-sm">
                <PillButton label={moment.cta} onPress={onUpgrade} />

                <Pressable
                  onPress={onDismiss}
                  accessibilityRole="button"
                  className="min-h-[48px] items-center justify-center active:opacity-70"
                >
                  <Text className="font-heading-bold text-subtle text-[14px] tracking-[1.5px] uppercase">
                    Not now
                  </Text>
                </Pressable>
              </View>
            </View>
          </SafeAreaView>
        </Animated.View>
      </View>
    </Modal>
  );
}

export default memo(ProPromptModal);
