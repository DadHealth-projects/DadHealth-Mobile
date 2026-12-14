import React, { useEffect, useRef, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { colors } from '../theme';
import { crisisServices, outsideUKCopy, openCrisisSupport, type CrisisAction } from '../lib/crisisSupport';

const body = 'font-body text-subtle text-[15px] leading-[22px]';
export default function CrisisSupportSheet({ onClose }: { onClose(): void }) {
  const [errors, setErrors] = useState<Partial<Record<CrisisAction, string | null>>>({});
  const pending = useRef(new Set<CrisisAction>());
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  async function launch(action: CrisisAction) {
    if (pending.current.has(action)) return;
    pending.current.add(action);
    setErrors(previous => ({ ...previous, [action]: null }));
    try {
      const error = await openCrisisSupport(action);
      if (alive.current) setErrors(previous => ({ ...previous, [action]: error }));
    } finally { pending.current.delete(action); }
  }
  const actionButton = (id: CrisisAction, label: string) => <View className="gap-xs">
    <Pressable onPress={() => void launch(id)} accessibilityRole="button"
      className="min-h-[48px] flex-row items-center justify-center gap-sm rounded-full bg-surface-raised px-lg py-[12px] active:opacity-75">
      <Feather name="phone" size={16} color={colors.lime} />
      <Text className="flex-shrink text-center font-heading-bold text-white text-[15px] tracking-[1.5px] uppercase">{label}</Text>
    </Pressable>
    {errors[id] ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" className="font-body text-danger text-[14px] leading-[20px]">{errors[id]}</Text> : null}
  </View>;
  return <Modal visible transparent animationType={Platform.OS === 'ios' ? 'slide' : 'none'} onRequestClose={onClose}>
    <View className="flex-1 justify-end">
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Dismiss urgent help" className="absolute inset-0 bg-black/75" />
      <SafeAreaView edges={['bottom']} style={{ maxHeight: '85%' }} className="rounded-t-[28px] border-t border-track bg-surface px-[20px] pt-md" accessibilityViewIsModal>
        <View className="mb-md h-[5px] w-[40px] self-center rounded-full bg-track" />
        <View className="flex-row items-start gap-md pb-md">
          <Text accessibilityRole="header" className="flex-1 font-heading text-white text-[32px] leading-[35px] uppercase">Need urgent help?</Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close urgent help" className="h-[48px] w-[48px] rounded-full border border-track bg-surface-raised items-center justify-center active:opacity-75">
            <Feather name="x" size={20} color={colors.text} />
          </Pressable>
        </View>
        <ScrollView style={{ flexShrink: 1 }} contentContainerClassName="gap-md pb-xl">
          <Text className={body}>UK support. Choose a service below. Calls and texts only start when you choose an action.</Text>
          {crisisServices.map(service => <View key={service.id} style={{ borderCurve: 'continuous' }} className="gap-sm rounded-[24px] bg-dark p-[20px]">
            <Text accessibilityRole="header" className="font-heading text-white text-[24px] leading-[27px] uppercase">{service.name}</Text>
            <Text className={body}>{service.detail}</Text>
            {actionButton(service.id, service.action)}
          </View>)}
          <View className="gap-sm">
            <Text className={body}>{outsideUKCopy}</Text>
            {actionButton('local', 'Outside the UK? Find local support')}
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  </Modal>;
}
