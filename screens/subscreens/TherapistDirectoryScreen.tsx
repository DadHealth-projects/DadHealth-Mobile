import React, { useCallback } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';

import AppTopBar from '../../components/AppTopBar';
import ScreenErrorNotice from '../../components/ScreenErrorNotice';
import MessageModal from '../../components/ui/MessageModal';
import StackHeader from '../../components/ui/StackHeader';
import PillButton from '../../components/ui/PillButton';
import ScreenHero from '../../components/mockup/ScreenHero';
import { useAuth } from '../../contexts/AuthContext';
import { useNetworkStatus } from '../../contexts/NetworkContext';
import { type Therapist, useTherapists } from '../../hooks/useTherapists';
import type { AppStackParamList } from '../../navigation/AppNavigator';
import { colors } from '../../theme';

export default function TherapistDirectoryScreen({ restricted = false }: { restricted?: boolean } = {}) {
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  const { user } = useAuth();
  const { isOffline } = useNetworkStatus();
  const directory = useTherapists(user?.id);
  const close = useCallback(() => navigation.goBack(), [navigation]);
  const openLogin = useCallback(() => navigation.navigate('Login'), [navigation]);
  const blocked = user && !directory.hasData;
  const recovery = (
    <View className="items-center gap-md">
      {directory.allowed === false ? (
        <MessageModal title="Membership required" message="Find a Therapist is available to active members only."
          dismissLabel="Back" onDismissed={close} />
      ) : isOffline ? (
        <Text className="font-body text-muted-text">Reconnect to view the directory.</Text>
      ) : directory.error ? (
        <>
          <ScreenErrorNotice message={directory.error} />
          <PillButton label="Retry" onPress={directory.refresh} />
        </>
      ) : <ActivityIndicator color={colors.lime} accessibilityLabel="Therapist directory" />}
    </View>
  );

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: colors.dark }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerClassName={blocked ? 'px-[20px] pt-md' : 'px-[20px] pt-md pb-xl gap-[20px]'} contentContainerStyle={{ flexGrow: 1 }}>
        {restricted ? <StackHeader title="Find a Therapist" onBack={close} /> : <AppTopBar variant="rings"
          leftAccessory={
            <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Go back" hitSlop={8} className="h-[44px] w-[44px] rounded-full border border-track bg-surface-raised items-center justify-center active:opacity-70">
              <Feather name="chevron-left" size={20} color={colors.text} />
            </Pressable>
          }
        />}

        {blocked ? (
          <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
            {recovery}
          </View>
        ) : (
          <>
            <ScreenHero
              eyebrow="Mental health support"
              headline={'Find someone\nwho gets it'}
              sub="Dad-friendly sessions, including evening and weekend availability."
            />
            {user && (directory.error || directory.loading) && !isOffline ? recovery : null}

            {!user ? (
              <View className="gap-md rounded-[24px] bg-surface p-[20px]">
                <Feather name="lock" size={24} color={colors.lime} />
                <Text className="font-heading-bold text-white text-[18px] uppercase">Login required</Text>
                <Text className="font-body text-muted-text text-[14px] leading-[20px]">Log in to access the therapist and counsellor directory.</Text>
                <PillButton label="Log in" onPress={openLogin} />
              </View>
            ) : directory.therapists.length === 0 ? (
              isOffline || directory.error || directory.loading ? null : (
                <View className="rounded-[24px] bg-surface p-[20px]">
                  <Text className="font-heading-bold text-white text-[17px] uppercase">No therapists available yet</Text>
                  <Text className="font-body text-muted-text text-[14px] leading-[19px] mt-xs">Therapist and counsellor listings will appear here.</Text>
                </View>
              )
            ) : (
              <View className="gap-sm">
                {directory.therapists.map((therapist) => <TherapistRow key={therapist.id} therapist={therapist} />)}
              </View>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function TherapistRow({ therapist }: { therapist: Therapist }) {
  return (
    <View className="rounded-[24px] bg-surface p-[20px] gap-md">
      <View className="flex-row items-start gap-md">
        <View className="h-[42px] w-[42px] rounded-full bg-lime items-center justify-center">
          <Feather name="heart" size={18} color={colors.dark} />
        </View>
        <View className="flex-1 min-w-0">
          <Text className="font-heading-bold text-white text-[16px] uppercase">{therapist.name}</Text>
          {therapist.spec ? <Text className="font-body text-muted-text text-[14px] leading-[18px] mt-xs">{therapist.spec}</Text> : null}
        </View>
      </View>
      <View className="flex-row gap-md border-t border-border pt-md">
        <Detail icon="calendar" label={therapist.availability ?? 'Unavailable'} />
        <Detail icon="credit-card" label={therapist.price_per_hour != null ? `£${therapist.price_per_hour}/hr` : 'Unavailable'} />
      </View>
      <Pressable
        disabled
        accessibilityRole="button"
        accessibilityState={{ disabled: true }}
        accessibilityLabel={'Book with ' + therapist.name}
        className="min-h-[44px] rounded-full border border-track bg-surface-raised items-center justify-center opacity-50"
      >
        <Text className="font-heading-bold text-white text-[12px] uppercase">Book</Text>
      </Pressable>
    </View>
  );
}

function Detail({ icon, label }: { icon: keyof typeof Feather.glyphMap; label: string }) {
  return (
    <View className="flex-1 flex-row items-center gap-xs min-w-0">
      <Feather name={icon} size={14} color={colors.lime} />
      <Text className="font-body text-muted-text text-[14px] leading-[20px] flex-1">{label}</Text>
    </View>
  );
}
