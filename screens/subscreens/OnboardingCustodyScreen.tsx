import MessageModal from '../../components/ui/MessageModal';
import type { OnboardingProgress } from '../../hooks/useOnboardingProgress';
import { Feather } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import PillButton from '../../components/ui/PillButton';
import Card from '../../components/Card';
import LimeButton from '../../components/LimeButton';
import { useAuth } from '../../contexts/AuthContext';
import { CHILD_AGE_OPTIONS, CUSTODY_OPTIONS, GOALS, LEGACY_CUSTODY_MAP, onboardingSaveErrorMessage, type CustodyPattern } from '../../lib/onboarding';
import { supabase } from '../../lib/supabase';
import type { AppStackParamList } from '../../navigation/AppNavigator';
import { colors } from '../../theme';

type PlanRenderProps = {
  onComplete: () => Promise<void>;
  onBack: () => void;
  saving: boolean;
  saveError: string | null;
  answersReady: boolean;
};
type Props = Partial<Pick<NativeStackScreenProps<AppStackParamList, 'OnboardingCustody'>, 'navigation'>> & {
  progress: OnboardingProgress;
  onBack?: () => void;
  onContinue?: () => void;
  renderPlan?: (props: PlanRenderProps) => React.ReactNode;
};

const SAVE_DEADLINE_MS = 15000;

export default function OnboardingCustodyScreen({ navigation, progress, onBack, onContinue, renderPlan }: Props) {
  const { user, acceptSavedOnboarding } = useAuth();
  const { pendingSaveOwner } = progress;
  const selection = progress.choices.custody as CustodyPattern | null;
  const ages = progress.choices.ages;
  const writing = useRef<AbortController | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setSaving(false);
    setError(null);
    return () => {
      writing.current?.abort();
      writing.current = null;
    };
  }, [user?.id]);

  const { goals } = progress.choices;
  const valid = goals.length === 1 && GOALS.some(goal => goal.title === goals[0])
    && CUSTODY_OPTIONS.some(option => option.value === selection)
    && (selection === 'no_children' || CHILD_AGE_OPTIONS.some(option => ages.includes(option.value)));

  const handleContinue = async () => {
    if (writing.current || !progress.ready || !valid || !selection) return;
    if (!user?.id) {
      setError("You're not signed in. Please sign in again to save your choices.");
      return;
    }

    // The family step only advances the local wizard. The final plan step owns completion.
    if (onContinue) { onContinue(); return; }

    const owner = user.id;
    const controller = new AbortController();
    writing.current = controller;
    let accepted = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setSaving(true);
    setError(null);

    const fields = 'user_id,goals,custody_pattern,kids_ages,onboarding_complete';
    const kids = selection === 'no_children' ? [] : ages;
    const matches = (row: { user_id: string; onboarding_complete: boolean | null; custody_pattern: string | null; goals: unknown; kids_ages: unknown }) =>
      row.user_id === owner && row.onboarding_complete === true && row.custody_pattern === selection &&
      JSON.stringify(row.goals) === JSON.stringify(goals) && JSON.stringify(row.kids_ages) === JSON.stringify(kids);
    const submit = async () => {
      // A lost response may still have committed. Reconcile before sending another write.
      if (pendingSaveOwner.current === owner) {
        const prior = await supabase.from('user_profile').select(fields).eq('user_id', owner)
          .abortSignal(controller.signal).maybeSingle();
        if (prior.error) throw prior.error;
        if (writing.current !== controller || controller.signal.aborted) return null;
        if (prior.data && (prior.data.user_id !== owner || matches(prior.data))) return prior.data;
      }
      pendingSaveOwner.current = owner;
      const { data, error } = await supabase.from('user_profile').upsert({
        user_id: owner, goals, custody_pattern: selection, kids_ages: kids,
        custody_arrangement: LEGACY_CUSTODY_MAP[selection], onboarding_complete: true,
      }, { onConflict: 'user_id' }).select(fields).abortSignal(controller.signal).single();
      if (error) {
        if (/^(23|42)/.test(error.code) && !controller.signal.aborted) pendingSaveOwner.current = null;
        throw error;
      }
      return data;
    };

    try {
      const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error('Onboarding save timeout'));
        }, SAVE_DEADLINE_MS);
      });
      const savedProfile = await Promise.race([submit(), deadline]);
      if (writing.current !== controller) return;
      if (!savedProfile || !matches(savedProfile)) {
        setError('We could not confirm your saved choices. Please try again.');
        return;
      }

      accepted = acceptSavedOnboarding(savedProfile);
      if (!accepted) setError('Your choices were saved. Tap Continue to finish setup.');
    } catch (saveError) {
      if (writing.current === controller) {
        setError(controller.signal.aborted
          ? "We couldn't confirm your save. Check your connection and try again."
          : onboardingSaveErrorMessage(saveError));
      }
    } finally {
      clearTimeout(timer);
      if (writing.current === controller) {
        if (!accepted) writing.current = null;
        setSaving(false);
      }
    }
  };

  if (renderPlan) {
    return <>{renderPlan({
      onComplete: handleContinue,
      onBack: () => onBack?.(),
      saving,
      saveError: error || progress.error || null,
      answersReady: progress.ready && valid,
    })}</>;
  }

  return (
    <SafeAreaView edges={onBack ? ['bottom'] : undefined} style={{ flex: 1, backgroundColor: colors.dark }}>
      <ScrollView
        contentContainerClassName="px-lg pt-lg pb-lg gap-lg"
        showsVerticalScrollIndicator={false}
      >
        <View className="flex-row gap-xs mb-sm">
          <View className="h-[6px] flex-1 rounded-full bg-lime" />
          <View className="h-[6px] flex-1 rounded-full bg-lime" />
          <View className="h-[6px] flex-1 rounded-full bg-lime" />
          <View className="h-[6px] flex-1 rounded-full bg-border" />
        </View>
        <View className="gap-sm">
          <Text className="font-heading-semibold text-lime text-[13px] tracking-label uppercase">
            Family details
          </Text>
          <Text accessibilityRole="header" className="font-heading text-white text-[36px] leading-[38px] uppercase">
            Tell us about your family
          </Text>
        </View>

        <View className="gap-sm">
          <Text className="font-heading-bold text-white text-[22px] leading-[26px]">Time with your kids</Text>
          <Text className="font-body text-white text-[14px] leading-[20px]">Choose one.</Text>
          {CUSTODY_OPTIONS.map(option => {
            const selected = selection === option.value;
            return (
              <Pressable key={option.value}
                  className={'flex-row gap-md items-start rounded-card border p-lg ' + (selected ? 'border-lime bg-lime/10' : 'border-border bg-card')}
                  onPress={() => { progress.change({ custody: option.value }); setError(null); }}
                  disabled={saving || !progress.ready}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected, disabled: saving || !progress.ready }}
                >
                    <Text className="text-[28px] leading-[32px]">{option.icon}</Text>
                    <View className="flex-1">
                      <Text className={`font-heading-bold text-[20px] leading-[22px] uppercase ${selected ? 'text-lime' : 'text-white'}`}>{option.label}</Text>
                      <Text className="font-body text-muted-text text-[14px] leading-[19px] mt-xs">{option.sub}</Text>
                    </View>
                    <Feather name={selected ? 'check-circle' : 'circle'} size={24} color={selected ? colors.lime : colors.text} />
              </Pressable>
            );
          })}
        </View>

        {selection !== 'no_children' ? <View className="gap-sm">
          <Text className="font-heading-bold text-white text-[22px]">Children’s ages</Text>
          <Text className="font-body text-white text-[14px]">Choose all that apply. Dad Days starts with your youngest child.</Text>
          {[...CHILD_AGE_OPTIONS, ...ages.filter(age => !CHILD_AGE_OPTIONS.some(o => o.value === age)).map(value => ({ value, label: value }))].map(option => (
            <Pressable key={option.value} accessibilityRole="checkbox" accessibilityState={{ checked: ages.includes(option.value) }}
              disabled={saving || !progress.ready} className={`min-h-[48px] flex-row items-center gap-md rounded-button border p-md ${ages.includes(option.value) ? 'border-lime bg-lime/10' : 'border-border bg-card'}`}
              onPress={() => progress.change({ ages: ages.includes(option.value) ? ages.filter(age => age !== option.value) : [...ages, option.value] })}>
              <Text className="flex-1 font-body text-white text-[16px] leading-[24px]">{option.label}</Text>
              <Feather name={ages.includes(option.value) ? 'check-square' : 'square'} size={24} color={ages.includes(option.value) ? colors.lime : colors.text} />
            </Pressable>
          ))}
        </View> : null}

        {selection && selection !== 'daily' && selection !== 'no_children' ? (
            <Card className="border-lime/50 bg-lime/10">
              <Text className="font-heading-bold text-lime text-[16px] leading-[18px] tracking-[0.5px] uppercase">Stay connected wherever you are</Text>
              <Text className="font-body text-muted-text text-[14px] leading-[21px] mt-sm">Connection matters even when you're apart. A call, a voice note or a shared photo are all ways to stay connected with your kids.</Text>
            </Card>
        ) : null}
      <View className="gap-sm pt-sm">

        {progress.ready ? <MessageModal title="Account setup" message={error || progress.error} /> : error || progress.error ? (
          <Text className="font-body text-[#F87171] text-[14px] leading-[20px]">{error || progress.error}</Text>
        ) : null}
        <LimeButton
          label="Continue" loadingLabel="Saving…"
          onPress={handleContinue}
          disabled={!valid || !progress.ready}
          loading={saving}
        />
        <PillButton
          label="Back"
          variant="secondary" shape="button"
          onPress={() => onBack ? onBack() : navigation?.goBack()}
          disabled={saving}
        />
      </View>
      </ScrollView>
    </SafeAreaView>
  );
}
