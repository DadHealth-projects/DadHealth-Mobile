import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import type { AppStackParamList } from '../../navigation/AppNavigator';
import GuestPage, { GuestSupport } from '../../components/guest/GuestPage';
import GuestProPreview from '../../components/guest/GuestProPreview';
import ListRow from '../../components/ui/ListRow';
import Surface from '../../components/ui/Surface';
import MindQuickFixes from '../../components/mind/MindQuickFixes';

export default function GuestMind() {
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  return (
    <GuestPage title="Mind">
      {showSignup => <>
        <GuestSupport prominent />
        <View className="gap-md">
          <Text className="font-heading-bold text-[24px] leading-[28px] text-white uppercase">How are you feeling right now?</Text>
          <View style={{ borderCurve: 'continuous' }} className="rounded-[24px] bg-lime p-[20px] gap-[6px]">
            <Text className="font-heading-bold text-dark text-[13px] tracking-[2px] uppercase">Start here</Text>
            <Text accessibilityRole="header" className="font-heading-bold text-dark text-[28px] leading-[32px] uppercase">5-minute Mind Reset</Text>
            <Text className="font-body text-dark text-[14px] leading-[20px]">1 minute of 4-4-4 breathing, then a guided reset.</Text>
            <Pressable onPress={() => navigation.navigate('Login')} accessibilityRole="button"
              className="mt-[6px] min-h-[48px] rounded-full bg-dark items-center justify-center px-md active:opacity-80">
              <Text className="font-heading-bold text-lime text-[15px] tracking-[2px] text-center uppercase">Sign in to start reset</Text>
            </Pressable>
          </View>
        </View>
        <MindQuickFixes rings onRequireSignIn={() => navigation.navigate('Login')} />
        <Surface className="py-xs">
          <ListRow icon="edit-3" title="Journal" detail="Write it down. Sign in to save."
            onPress={() => navigation.navigate('Login')} accessibilityLabel="Sign in to journal" />
        </Surface>
        <GuestProPreview preview={require('../../assets/mind-plan-blurred-preview.png')}
          label="Personalised" title="Personalised Mind Plan" description="A seven-day plan shaped around your goals."
          onPress={showSignup} />
      </>}
    </GuestPage>
  );
}
