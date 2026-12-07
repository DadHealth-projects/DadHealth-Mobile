import { FormScrollView as ScrollView, FormKeyboardAvoidingView as KeyboardAvoidingView } from '../../components/FormKeyboard';
import React, { useCallback, useMemo, useState } from 'react';
import { Keyboard, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useNavigation, type NavigationProp } from '@react-navigation/native';

import AppTopBar from '../../components/AppTopBar';
import InlineFormError from '../../components/InlineFormError';
import LimeButton from '../../components/LimeButton';
import ProLockedPreview from '../../components/ProLockedPreview';
import ScreenHero from '../../components/mockup/ScreenHero';
import { useAuth } from '../../contexts/AuthContext';
import { useDashboard } from '../../hooks/useDashboard';
import { useEntitlement } from '../../hooks/useEntitlement';
import { PRO_LOCKS } from '../../lib/proMoments';
import { navigateToProSubscription } from '../../lib/proNavigation';
import {
  ACTIVITY_LABELS,
  calculateTDEE,
  ftInchesToCm,
  lbsToKg,
  type TDEEActivityLevel,
  type TDEEGender,
  type TDEEResult,
} from '../../lib/tdee';
import type { AppStackParamList } from '../../navigation/AppNavigator';
import { colors } from '../../theme';

type UnitSystem = 'metric' | 'imperial';
const ACTIVITIES = (Object.keys(ACTIVITY_LABELS) as TDEEActivityLevel[]).map((value) => ({ value, label: ACTIVITY_LABELS[value] }));

export default function TDEECalculatorScreen() {
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  const { user } = useAuth();
  // Reads the shared dashboard store, so this adds no extra network round trip.
  const { data: dashboard } = useDashboard(user?.id);
  const entitlement = useEntitlement({
    isPro: dashboard?.isPro ?? null,
    trialActive: dashboard?.trialActive ?? null,
    loading: dashboard == null,
  });
  const tdeeAccess = entitlement.can('full_tdee');
  const [units, setUnits] = useState<UnitSystem>('metric');
  const [gender, setGender] = useState<TDEEGender>('male');
  const [age, setAge] = useState('');
  const [weight, setWeight] = useState('');
  const [heightCm, setHeightCm] = useState('');
  const [heightFt, setHeightFt] = useState('');
  const [heightIn, setHeightIn] = useState('');
  const [activityLevel, setActivityLevel] = useState<TDEEActivityLevel>('moderate');
  const [activityOpen, setActivityOpen] = useState(false);
  const [result, setResult] = useState<TDEEResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const close = useCallback(() => navigation.goBack(), [navigation]);
  const openPro = useCallback(() => navigateToProSubscription(navigation, 'full_tdee', 'Full TDEE targets', user?.id, 'lock'), [navigation, user?.id]);

  // Editing any value clears the previous validation message.
  const editField = useCallback(
    (setter: (value: string) => void) => (value: string) => {
      setter(value);
      setError(null);
    },
    [],
  );

  const calculate = useCallback(() => {
    setError(null);
    const parsedAge = Number(age);
    const resolvedWeight = units === 'metric' ? Number(weight) : lbsToKg(Number(weight));
    const resolvedHeight = units === 'metric' ? Number(heightCm) : ftInchesToCm(Number(heightFt), Number(heightIn || '0'));
    if (!parsedAge || parsedAge < 15 || parsedAge > 100 || !resolvedWeight || resolvedWeight < 30 || resolvedWeight > 300 || !resolvedHeight || resolvedHeight < 100 || resolvedHeight > 250) {
      setResult(null);
      setError('Enter valid values. Age: 15-100, weight: 30-300 kg, height: 100-250 cm.');
      return;
    }
    setResult(calculateTDEE({ age: parsedAge, weightKg: resolvedWeight, heightCm: resolvedHeight, gender, activityLevel }));
  }, [activityLevel, age, gender, heightCm, heightFt, heightIn, units, weight]);

  const reset = useCallback(() => {
    setAge(''); setWeight(''); setHeightCm(''); setHeightFt(''); setHeightIn(''); setResult(null); setError(null);
  }, []);
  const insights = useMemo(() => result ? buildInsights(result) : [], [result]);

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.dark }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" contentContainerClassName="px-lg pt-lg pb-xl gap-xl">
          <AppTopBar leftAccessory={<Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Go back" hitSlop={8} className="h-[44px] w-[44px] rounded-full border border-border items-center justify-center active:opacity-70"><Feather name="chevron-left" size={20} color={colors.text} /></Pressable>} />
          <ScreenHero eyebrow="TDEE calculator" headline={'Know your\ndaily fuel'} sub="Calculate calories for your body, activity and goal." />

          <View className="gap-lg">
            <SegmentedControl options={[{ value: 'metric', label: 'Metric' }, { value: 'imperial', label: 'Imperial' }]} value={units} onChange={(value) => { setUnits(value); setResult(null); setError(null); }} />
            <View>
              <Text className="font-heading-bold text-tertiary-text text-[9px] tracking-[0.8px] uppercase mb-sm">Gender</Text>
              <SegmentedControl options={[{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }]} value={gender} onChange={(value) => { setGender(value); setError(null); }} />
            </View>
            <View className="flex-row gap-md">
              <NumberField label="Age" value={age} onChange={editField(setAge)} placeholder="35" />
              <NumberField label={units === 'metric' ? 'Weight kg' : 'Weight lbs'} value={weight} onChange={editField(setWeight)} placeholder={units === 'metric' ? '85' : '185'} />
            </View>
            {units === 'metric' ? <NumberField label="Height cm" value={heightCm} onChange={editField(setHeightCm)} placeholder="178" /> : <View className="flex-row gap-md"><NumberField label="Height ft" value={heightFt} onChange={editField(setHeightFt)} placeholder="5" /><NumberField label="Height in" value={heightIn} onChange={editField(setHeightIn)} placeholder="10" /></View>}
            <View className="border-y border-border">
              <DropdownTrigger label="Activity" value={ACTIVITY_LABELS[activityLevel]} open={activityOpen} onPress={() => setActivityOpen((open) => !open)} />
            </View>
            {activityOpen ? <DropdownOptions options={ACTIVITIES} value={activityLevel} onChange={(value) => { setActivityLevel(value); setActivityOpen(false); setError(null); }} /> : null}
          </View>

          <View className="gap-sm"><InlineFormError message={error} /><LimeButton label="Calculate TDEE" onPress={calculate} />{result ? <Pressable onPress={reset} accessibilityRole="button" className="min-h-[44px] items-center justify-center"><Text className="font-heading-bold text-muted-text text-[12px] uppercase">Reset</Text></Pressable> : null}</View>

          {result ? (
            <View className="gap-xl border-t border-border pt-lg">
              <View className="flex-row flex-wrap gap-sm">
                <ResultStat label="BMR" value={result.bmr.toLocaleString()} detail="kcal/day" />
                <ResultStat label="TDEE" value={result.tdee.toLocaleString()} detail="kcal/day" />
                <ResultStat label="BMI" value={String(result.bmi)} detail={result.bmiCategory} />
                <ResultStat label="Activity" value={activityLevel.replace('_', ' ')} />
              </View>
              <View className="gap-md">
                <Text className="font-heading-bold text-lime text-[11px] tracking-label uppercase">Calorie targets</Text>
                <TargetRow label="Maintenance" value={result.maintenance} detail="Hold your current weight" highlighted />
                {tdeeAccess === true ? (
                  <>
                    <TargetRow label="Fat loss" value={result.fatLoss} detail="500 kcal daily deficit" />
                    <TargetRow label="Aggressive cut" value={result.aggressiveFatLoss} detail="750 kcal daily deficit" />
                    <TargetRow label="Lean bulk" value={result.muscleGain} detail="300 kcal daily surplus" />
                  </>
                ) : null}
              </View>

              {tdeeAccess === true ? (
                <View className="gap-md"><Text className="font-heading-bold text-lime text-[11px] tracking-label uppercase">Insights</Text>{insights.map((text, index) => <View key={index} className="border-l-2 border-lime pl-md"><Text className="font-body text-muted-text text-[14px] leading-[18px]">{text}</Text></View>)}</View>
              ) : tdeeAccess === false ? (
                <ProLockedPreview lock={PRO_LOCKS.fullTdee} source="full_tdee" feature="full_tdee" userId={user?.id} onPress={openPro}>
                  <View className="gap-md">
                    {['Fat loss', 'Aggressive cut', 'Lean bulk'].map(label => (
                      <View key={label} className="flex-row items-center justify-between gap-md border-b border-border pb-md">
                        <View className="flex-1 gap-xs">
                          <Text className="font-heading-bold text-white text-[14px] uppercase">{label}</Text>
                          <View className="h-[10px] w-[70%] rounded-full bg-muted-text" />
                        </View>
                        <View className="h-[24px] w-[72px] rounded-md bg-muted-text" />
                      </View>
                    ))}
                  </View>
                </ProLockedPreview>
              ) : null}
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function buildInsights(result: TDEEResult) {
  const first = result.bmi < 18.5
    ? `Your BMI of ${result.bmi} is below the healthy range. A quality calorie surplus can support healthy weight gain.`
    : result.bmi < 25
      ? `Your BMI of ${result.bmi} is in the healthy range. ${result.maintenance.toLocaleString()} kcal supports your current body composition.`
      : result.bmi < 30
        ? `Your BMI of ${result.bmi} is in the overweight range. A 500 kcal daily deficit targets about 0.5 kg loss per week.`
        : `Your BMI of ${result.bmi} is in the obese range. Consider professional guidance before using a larger deficit.`;
  const items = [first];
  if (result.tdee > 3000) items.push('Your high TDEE reflects significant activity. Fuel training with adequate carbohydrates.');
  items.push(`Your BMR is ${result.bmr.toLocaleString()} kcal. This is the energy your body uses at complete rest.`);
  items.push('This estimate uses the Mifflin-St Jeor formula. Adjust by 100-200 kcal after two weeks of real-world results.');
  return items;
}

function SegmentedControl<T extends string>({ options, value, onChange }: { options: readonly { value: T; label: string }[]; value: T; onChange: (value: T) => void }) {
  return <View className="flex-row border border-border">{options.map((option, index) => { const selected = option.value === value; return <Pressable key={option.value} onPress={() => onChange(option.value)} accessibilityRole="button" accessibilityState={{ selected }} className={`flex-1 min-h-[44px] items-center justify-center ${index ? 'border-l border-border' : ''} ${selected ? 'bg-lime/10' : ''}`}><Text className={`font-heading-bold text-[12px] uppercase ${selected ? 'text-lime' : 'text-muted-text'}`}>{option.label}</Text></Pressable>; })}</View>;
}

function NumberField({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (value: string) => void; placeholder: string }) {
  return <View className="flex-1 gap-xs"><Text className="font-heading-bold text-tertiary-text text-[9px] tracking-[0.8px] uppercase">{label}</Text><TextInput value={value} onChangeText={(next) => onChange(next.replace(/[^0-9.]/g, ''))} placeholder={placeholder} placeholderTextColor="rgba(255,255,255,0.6)" keyboardType={Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'numeric'} returnKeyType="done" onSubmitEditing={() => Keyboard.dismiss()} accessibilityLabel={label} className="min-h-[48px] border-b border-border font-heading-bold text-white text-[17px] py-sm" /></View>;
}

function DropdownTrigger({ label, value, open, onPress }: { label: string; value: string; open: boolean; onPress: () => void }) {
  return <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ expanded: open }} className="px-sm py-md"><View className="flex-row items-center gap-xs"><Feather name="activity" size={14} color={colors.lime} /><Text className="font-heading-bold text-tertiary-text text-[9px] tracking-[0.8px] uppercase">{label}</Text></View><View className="flex-row items-center gap-xs mt-xs"><Text numberOfLines={1} className="font-heading-bold text-white text-[12px] uppercase flex-1">{value}</Text><Feather name={open ? 'chevron-up' : 'chevron-down'} size={15} color={colors.lime} /></View></Pressable>;
}

function DropdownOptions<T extends string>({ options, value, onChange }: { options: readonly { value: T; label: string }[]; value: T; onChange: (value: T) => void }) {
  return <View className="border-b border-border">{options.map((option, index) => { const selected = option.value === value; return <Pressable key={option.value} onPress={() => onChange(option.value)} accessibilityRole="button" accessibilityState={{ selected }} className={`min-h-[44px] flex-row items-center justify-between px-sm ${index ? 'border-t border-border' : ''} ${selected ? 'bg-lime/10' : ''}`}><Text className={`font-heading-bold text-[12px] uppercase flex-1 ${selected ? 'text-lime' : 'text-white'}`}>{option.label}</Text>{selected ? <Feather name="check" size={17} color={colors.lime} /> : null}</Pressable>; })}</View>;
}

function ResultStat({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return <View className="w-[48%] min-h-[110px] rounded-button border border-border bg-card p-md"><Text numberOfLines={1} adjustsFontSizeToFit className="font-heading text-lime text-[25px] uppercase">{value}</Text><Text className="font-heading-bold text-muted-text text-[10px] uppercase mt-xs">{label}</Text>{detail ? <Text className="font-body text-tertiary-text text-[14px] leading-[18px] mt-xs">{detail}</Text> : null}</View>;
}

function TargetRow({ label, value, detail, highlighted = false }: { label: string; value: number; detail: string; highlighted?: boolean }) {
  return <View className={`flex-row items-center justify-between gap-md border-b pb-md ${highlighted ? 'border-lime/50' : 'border-border'}`}><View className="flex-1"><Text className={`font-heading-bold text-[14px] uppercase ${highlighted ? 'text-lime' : 'text-white'}`}>{label}</Text><Text className="font-body text-tertiary-text text-[14px] leading-[20px] mt-xs">{detail}</Text></View><Text className={`font-heading text-[25px] ${highlighted ? 'text-lime' : 'text-white'}`}>{value.toLocaleString()} <Text className="text-[11px]">kcal</Text></Text></View>;
}
