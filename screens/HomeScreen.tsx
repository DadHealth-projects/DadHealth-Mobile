import React from 'react';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';
import ScoreRings from '../components/ui/ScoreRings';
import Surface from '../components/ui/Surface';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import GuestPage, { GuestSupport } from '../components/guest/GuestPage';
import PillButton from '../components/ui/PillButton';
import type { AppStackParamList } from '../navigation/AppNavigator';
import type { BottomTabsParamList } from '../navigation/BottomTabNavigator';
import { pillarColors } from '../theme';

const pillars = [
  { name: 'Mind', pillar: 'mind', tab: 'Mind', detail: 'A 5-minute reset when you need one' },
  { name: 'Body', pillar: 'body', tab: 'Fit', detail: 'A free workout every week' },
  { name: 'Bond', pillar: 'bond', tab: 'Bond', detail: 'Time with your kids that counts' },
] as const;

// Illustration only. Never read a guest or member score here.
function ExampleScore() {
  return (
    <View accessible accessibilityLabel="Example score, 72">
      <ScoreRings size={152} values={{ mind: 81, body: 72, bond: 63 }}>
        <Text maxFontSizeMultiplier={1.2} className="font-heading text-white text-[32px] leading-[37px]">72</Text>
        <Text maxFontSizeMultiplier={1.1} className="font-heading-bold text-lime mt-[3px] text-[11px] tracking-[1px] uppercase">Example</Text>
      </ScoreRings>
    </View>
  );
}

export default function HomeScreen() {
  const navigation = useNavigation<NavigationProp<AppStackParamList & BottomTabsParamList>>();
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 360;
  return (
    <GuestPage title="Today">
      {showSignup => <>
        <View className="gap-sm">
          <Text accessibilityRole="header" className="font-heading text-[48px] leading-[49px] text-white uppercase">Welcome, Dad.</Text>
          <Text className="font-body text-[16px] leading-[22px] text-white/75">One score for how you're really doing as a dad. Mind, Body and Bond.</Text>
        </View>
        <Surface className={`items-center gap-md ${fontScale > 1.3 || width < 375 ? '' : 'flex-row'}`}>
          <ExampleScore />
          <View className="flex-shrink gap-[6px]">
            <Text className="font-body-semibold text-white text-[14px] leading-[19px]">Your score builds from your first check-in.</Text>
            <Text className="font-body text-white/75 text-[13px] leading-[18px]">Check in on your Mind, Body and Bond.</Text>
          </View>
        </Surface>
        <View className="gap-sm">
          <PillButton label="Start free trial" onPress={showSignup} />
          <Text className="font-body text-center text-subtle text-[14px] leading-[20px]">For eligible accounts.</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="I already have an account" onPress={() => navigation.navigate('Login')} className="min-h-[44px] items-center justify-center">
            <Text className="font-body-semibold text-white underline text-[14px]">I already have an account</Text>
          </Pressable>
        </View>
        <View className={`gap-[10px] ${fontScale > 1.3 ? '' : 'flex-row'}`}>
          {pillars.map(({ name, pillar, tab, detail }) => (
            <Pressable key={tab} accessibilityRole="button" onPress={() => navigation.navigate(tab)}
              style={{ borderCurve: 'continuous', flexGrow: 1, flexBasis: fontScale > 1.3 ? '100%' : 0 }}
              className={`min-h-[76px] gap-sm py-[12px] bg-surface rounded-[20px] active:opacity-80 ${compact ? 'px-sm' : 'px-[14px]'}`}>
              <View className="flex-row items-center gap-[6px]">
                <View className="h-[8px] w-[8px] rounded-full" style={{ backgroundColor: pillarColors[pillar] }} />
                <Text className="flex-shrink font-heading-bold text-subtle text-[13px] tracking-[2px] uppercase">{name}</Text>
              </View>
              <Text className="font-body text-white/75 text-[13px] leading-[17px]">{detail}</Text>
            </Pressable>
          ))}
        </View>
        <Text className="font-body text-white/75 text-[14px] leading-[19px]">
          <Text className="font-body-semibold text-white">1 in 8 men</Text> in England reported symptoms of a common mental health problem in 2014. You don't have to do it alone.
        </Text>
        <GuestSupport />
      </>}
    </GuestPage>
  );
}
