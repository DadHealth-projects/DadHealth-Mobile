import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import PillButton from '../ui/PillButton';
import SectionLabel from '../ui/SectionLabel';
import { colors } from '../../theme';

/**
 * Brief 06: a short first-run tour (3 screens at most) that ends on the first
 * daily check-in. No paywall, skippable at every step. Copy is the proposal sent
 * to the client and is kept here so it can be revised in one place.
 */
export const FIRST_RUN_TOUR_STEPS = [
  {
    eyebrow: 'Your score',
    title: 'Your Dad Health Score',
    body: 'One number that shows how you are doing over the last seven days. Small daily actions make a difference, so every check-in, workout and moment with your kids counts.',
  },
  {
    eyebrow: 'Three pillars',
    title: 'Body, Mind and Bond',
    body: 'Body is moving and resting well. Mind is a few minutes to reset or reflect. Bond is time with your kids, in person or from afar. Your score brings all three together.',
  },
  {
    eyebrow: 'Get started',
    title: 'Your first check-in',
    body: 'It takes a few seconds: how you feel, your energy and your connection. Check in each day to build your streak.',
  },
] as const;

export default function FirstRunTour({ visible, onFinish, onShow, onDismiss }: {
  visible: boolean;
  /** startCheckIn is true only when the dad chose to start his check-in from the last step. */
  onFinish: (startCheckIn: boolean) => void;
  onShow?: () => void;
  onDismiss?: () => void;
}) {
  const [index, setIndex] = useState(0);
  const step = FIRST_RUN_TOUR_STEPS[index];
  const last = index === FIRST_RUN_TOUR_STEPS.length - 1;

  return (
    <Modal visible={visible} animationType="fade" statusBarTranslucent onRequestClose={() => onFinish(false)} onShow={onShow} onDismiss={onDismiss}>
      <SafeAreaProvider>
        <SafeAreaView edges={['top', 'bottom', 'left', 'right']} style={{ flex: 1, backgroundColor: colors.dark }}>
          <View className="flex-row items-center justify-between px-[20px] pt-sm">
            <Text className="font-heading text-white text-[24px] uppercase"><Text className="text-lime">Dad</Text> Health</Text>
            <Pressable onPress={() => onFinish(false)} accessibilityRole="button" accessibilityLabel="Skip the introduction" className="min-h-[44px] justify-center px-xs">
              <Text className="font-heading-bold text-subtle text-[13px] tracking-[1.5px] uppercase">Skip</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerClassName="flex-grow justify-center px-[20px] py-lg gap-md">
            <SectionLabel>{step.eyebrow}</SectionLabel>
            <Text accessibilityRole="header" className="font-heading text-white text-[44px] leading-[46px] uppercase">{step.title}</Text>
            <Text className="font-body text-subtle text-[17px] leading-[25px]">{step.body}</Text>
          </ScrollView>
          <View className="gap-lg px-[20px] pb-lg pt-sm">
            <View className="flex-row gap-xs" accessibilityLabel={`Step ${index + 1} of ${FIRST_RUN_TOUR_STEPS.length}`}>
              {FIRST_RUN_TOUR_STEPS.map((item, i) => (
                <View key={item.title} className={`h-[6px] flex-1 rounded-full ${i <= index ? 'bg-lime' : 'bg-track'}`} />
              ))}
            </View>
            <PillButton
              label={last ? 'Start my check-in' : 'Next'}
              onPress={() => (last ? onFinish(true) : setIndex(index + 1))}
            />
          </View>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}
