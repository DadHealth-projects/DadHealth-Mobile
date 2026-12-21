import React, { useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import type { AppStackParamList } from '../../navigation/AppNavigator';
import { useTabBarClearance } from '../../navigation/tabBarLayout';
import BrandWordmark from '../BrandWordmark';
import CrisisSupportSheet from '../CrisisSupportSheet';
import PillButton from '../ui/PillButton';

type GuestPageProps = {
  title: string;
  children: React.ReactNode | ((showSignup: () => void) => React.ReactNode);
};

export default function GuestPage({ title, children }: GuestPageProps) {
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  const { width } = useWindowDimensions();
  const today = title === 'Today';
  const titleSize = today ? 25 : title === 'Community' ? (width < 375 ? 23 : 29) : 38;
  const paddingBottom = useTabBarClearance(false);
  const [prompt, setPrompt] = useState<'closed' | 'open' | 'login' | 'signup'>('closed');
  const signIn = () => navigation.navigate('Login');
  const close = () => setPrompt('closed');
  const openLogin = (mode: 'login' | 'signup') => {
    close();
    if (mode === 'signup') navigation.navigate('Login', { mode });
    else signIn();
  };
  const continueToLogin = (mode: 'login' | 'signup') => {
    // Wait for native dismissal on iOS before presenting another screen.
    if (Platform.OS === 'ios') setPrompt(mode);
    else openLogin(mode);
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} className="flex-1 bg-dark">
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom }}
        contentContainerClassName="px-lg pt-lg gap-xl">
        <View className="flex-row items-center justify-between gap-sm">
          <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit
            style={{ fontSize: titleSize, lineHeight: titleSize + (today ? 3 : 4) }}
            className="flex-1 font-heading uppercase text-white">
            {title}
          </Text>
          <BrandWordmark
            source={today ? require('../../assets/02. DAD HEALTH LOGO_COLOR_Dark BG.png') : require('../../assets/DH LOGO_LimeWhite_DarkBG.png')}
            width={today ? 160 : 49}
            height={40}
            style={{ maxWidth: '50%' }}
          />
          <View className="flex-1 items-end">
            <Pressable accessibilityRole="button" onPress={signIn} className="min-h-[44px] justify-center active:opacity-70">
              <Text className="font-body-semibold text-white underline text-[15px]">Sign in</Text>
            </Pressable>
          </View>
        </View>
        {typeof children === 'function' ? children(() => setPrompt('open')) : children}
      </ScrollView>
      {prompt !== 'closed' && (
        <Modal transparent visible={prompt === 'open'} animationType="slide" onRequestClose={close}
          onDismiss={() => { if (prompt === 'login' || prompt === 'signup') openLogin(prompt); }}>
          <View className="flex-1 justify-end">
            <Pressable accessibilityRole="button" accessibilityLabel="Dismiss" onPress={close} className="absolute inset-0 bg-black/60" />
            <SafeAreaView edges={['bottom', 'left', 'right']} accessibilityViewIsModal style={{ maxHeight: '90%' }}
              className="rounded-t-[28px] border-t border-track bg-surface px-[24px] pt-[12px]">
              <View className="mb-[18px] h-[5px] w-[44px] self-center rounded-full bg-white/30" />
              <ScrollView style={{ flexShrink: 1 }} contentContainerClassName="gap-[14px] pb-md">
                <Text accessibilityRole="header" className="font-heading uppercase text-white text-[41px] leading-[41px]">Create your Dad Health account</Text>
                <Text className="font-body text-[17px] leading-[22px] text-white/75">Create a free account to track your progress, keep a journal and build your Dad Health Score.</Text>
                <View className="rounded-[14px] bg-dark border border-track p-md">
                  <Text className="font-body text-white text-[14px] leading-[19px]">Choose <Text className="font-body-semibold text-lime">Create Account</Text> on the next screen. Check trial eligibility in Pro after signing in.</Text>
                </View>
                <PillButton label="Continue to sign up" onPress={() => continueToLogin('signup')} />
                <Pressable accessibilityRole="button" className="min-h-[54px] items-center justify-center rounded-full border border-white/30 px-md active:opacity-70" onPress={() => continueToLogin('login')}>
                  <Text className="text-center font-body-semibold text-white text-[16px]">I already have an account</Text>
                </Pressable>
                <Pressable accessibilityRole="button" className="min-h-[44px] justify-center items-center" onPress={close}>
                  <Text className="font-body-semibold text-[15px] underline text-white/75">Not now</Text>
                </Pressable>
              </ScrollView>
            </SafeAreaView>
          </View>
        </Modal>
      )}
    </SafeAreaView>
  );
}

export function GuestSupport({ prominent = false }: { prominent?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {prominent ? (
        <View className="flex-row flex-wrap items-center gap-[12px] bg-white p-[20px] rounded-[24px]">
          <View className="grow basis-[168px] gap-xs">
            <Text className="font-heading text-dark text-[20px] leading-[23px] uppercase">Need urgent help?</Text>
            <Text className="font-body text-dark text-[14px] leading-[19px]">Free, confidential support. No account needed.</Text>
          </View>
          <Pressable accessibilityRole="button" onPress={() => setOpen(true)} className="grow items-center justify-center rounded-full bg-dark min-h-[48px] px-md">
            <Text className="font-body-semibold text-white text-[14px] uppercase">Get help now</Text>
          </Pressable>
        </View>
      ) : (
        <Pressable accessibilityRole="button" onPress={() => setOpen(true)} className="rounded-full border border-white/30 min-h-[50px] px-sm items-center justify-center">
          <Text className="font-body-semibold text-center text-[15px] text-white">Need urgent help? Get support now</Text>
        </Pressable>
      )}
      {open && <CrisisSupportSheet onClose={() => setOpen(false)} />}
    </>
  );
}
