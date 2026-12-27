import { webUrl } from '../../lib/webUrl';
import { FormScrollView as ScrollView, FormKeyboardAvoidingView as KeyboardAvoidingView } from '../../components/FormKeyboard';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Keyboard, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useNavigation, type NavigationProp } from '@react-navigation/native';

import AppTopBar from '../../components/AppTopBar';
import InlineFormError from '../../components/InlineFormError';
import LimeButton from '../../components/LimeButton';
import ProUpgradeSection from '../../components/ProUpgradeSection';
import ScreenHero from '../../components/mockup/ScreenHero';
import TagPill from '../../components/dashboard/TagPill';
import { useAuth } from '../../contexts/AuthContext';
import { useNetworkStatus } from '../../contexts/NetworkContext';
import { useDashboard } from '../../hooks/useDashboard';
import { useEntitlement } from '../../hooks/useEntitlement';
import { PRO_LOCKS } from '../../lib/proMoments';
import { navigateToProSubscription } from '../../lib/proNavigation';
import { supabase } from '../../lib/supabase';
import type { AppStackParamList } from '../../navigation/AppNavigator';
import { colors } from '../../theme';


const WEB_URL = webUrl;
const CALORIES = [1800, 2000, 2200, 2500, 2800] as const;
const MEALS = [2, 3, 4, 5] as const;
const ADULTS = [1, 2, 3, 4, 5, 6] as const;
const DIETS = [
  { value: 'none', label: 'No strict diet' },
  { value: 'vegetarian', label: 'Vegetarian' },
  { value: 'vegan', label: 'Vegan' },
  { value: 'glutenFree', label: 'Gluten-free' },
  { value: 'dairyFree', label: 'Dairy-free' },
] as const;

const MEAL_ORDER: Record<string, number> = {
  breakfast: 0,
  lunch: 1,
  dinner: 2,
  snack: 3,
  snacks: 3,
};

const mealOrder = (name: string) =>
  MEAL_ORDER[name.trim().toLowerCase()] ?? 99;

type Meal = { name?: string; ingredients?: string[]; macros?: Record<string, string | number>; prep_time?: string };
type GrocerySection = { category: string; items: string[] };
type MealPlan = {
  id?: string;
  plan: Array<{ day?: string; meals?: Record<string, Meal> }>;
  grocery_list?: GrocerySection[] | string[];
};

export default function MealPlannerScreen() {
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  const { user, session } = useAuth();
  const { isOffline, showOfflineAction } = useNetworkStatus();
  const { data, loading: entitlementLoading, refresh: refreshEntitlement } = useDashboard(user?.id);
  const entitlement = useEntitlement({
    isPro: data?.isPro ?? null,
    trialActive: data?.trialActive ?? null,
    loading: entitlementLoading,
  });
  const mealPlannerAccess = entitlement.can('meal_planner');
  const [accessCheckAttempted, setAccessCheckAttempted] = useState(false);
  const [calorieTarget, setCalorieTarget] = useState<(typeof CALORIES)[number]>(2200);
  const [mealsPerDay, setMealsPerDay] = useState<(typeof MEALS)[number]>(4);
  const [adults, setAdults] = useState<(typeof ADULTS)[number]>(1);
  const [dietaryPreference, setDietaryPreference] = useState<(typeof DIETS)[number]['value']>('none');
  const [preferences, setPreferences] = useState('');
  const [generatedPlan, setGeneratedPlan] = useState<MealPlan | null>(null);
  const [generatedPlanUserId, setGeneratedPlanUserId] = useState<string | null>(null);
  const [selectedDay, setSelectedDay] = useState(0);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openFilter, setOpenFilter] = useState<'calories' | 'meals' | 'adults' | 'diet' | null>(null);
  const savedPlanRequest = useRef(0);
  const scrollRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  const revealResults = useRef(false);
  const [resultsVersion, setResultsVersion] = useState(0);

  const visiblePlan = mealPlannerAccess === true && generatedPlanUserId === user?.id ? generatedPlan : null;
  const displayedDay = visiblePlan?.plan[selectedDay];
  const grocerySections = useMemo(() => normalizeGroceryList(visiblePlan?.grocery_list), [visiblePlan]);
  const close = useCallback(() => navigation.goBack(), [navigation]);
  const openLogin = useCallback(() => navigation.navigate('Login'), [navigation]);
  const openPro = useCallback(() => navigateToProSubscription(navigation, 'meal_planner', 'Meal Planner', user?.id, 'lock'), [navigation, user?.id]);

  useFocusEffect(useCallback(() => {
    const requestId = ++savedPlanRequest.current;
    const userId = user?.id;
    const accessToken = session?.access_token;
    if (!userId || !accessToken || mealPlannerAccess !== true) {
      if (!userId) {
        setGeneratedPlan(null);
        setGeneratedPlanUserId(null);
      }
      return () => { savedPlanRequest.current += 1; };
    }

    void (async () => {
      try {
        const response = await fetch(`${WEB_URL}/api/generate-meal-plan`, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Cache-Control': 'no-cache',
          },
        });
        if (!response.ok) return;
        const payload = await response.json() as { savedPlan?: MealPlan | null };
        if (savedPlanRequest.current !== requestId) return;
        setGeneratedPlan(payload.savedPlan ?? null);
        setGeneratedPlanUserId(userId);
        setSelectedDay(0);
      } catch {
        // Keep any in-memory plan visible if this reload fails temporarily.
      }
    })();

    return () => { savedPlanRequest.current += 1; };
  }, [mealPlannerAccess, session?.access_token, user?.id]));

  const generate = useCallback(async () => {
    setError(null);
    const userId = user?.id;
    if (!userId || !session?.access_token) return openLogin();
    if (mealPlannerAccess === false) return openPro();
    if (mealPlannerAccess !== true) return;
    if (isOffline) { showOfflineAction('meal_plan'); return; }

    // A slow focus reload must not replace a newly generated plan with older data.
    savedPlanRequest.current += 1;
    setGenerating(true);
    let accessToken = session.access_token;
    const tokenCheck = await supabase.auth.getUser(accessToken);
    if (tokenCheck.error || !tokenCheck.data.user) {
      const refreshed = await supabase.auth.refreshSession();
      accessToken = refreshed.data.session?.access_token ?? '';
      if (!accessToken) {
        setGenerating(false);
        setError('Your session has expired. Please log in again.');
        return;
      }
    }

    try {
      const response = await fetch(`${WEB_URL}/api/generate-meal-plan`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
          'X-Request-Id': `mobile-${Date.now()}`,
        },
        body: JSON.stringify({ calorieTarget, dietaryPreference, preferences: preferences.trim(), mealsPerDay, adults }),
      });
      if (response.status === 429) {
        setError('You have reached your hourly meal plan limit. Please wait and try again.');
        return;
      }

      const payload = await response.json() as MealPlan & {
        error?: string;
        code?: string;
        source?: string;
      };

      if (
        payload?.code === 'provider_unavailable' ||
        payload?.source === 'fallback'
      ) {
        setError('Meal planner is temporarily unavailable. Please try again later.');
        return;
      }

      if (
        !response.ok ||
        payload?.source !== 'ai_generated' ||
        !Array.isArray(payload.plan) ||
        payload.plan.length === 0
      ) {
        throw new Error('generation_failed');
      }

      Keyboard.dismiss();
      setOpenFilter(null);
      revealResults.current = true;
      setResultsVersion(version => version + 1);
      setGeneratedPlan(payload);
      setGeneratedPlanUserId(userId);
      setSelectedDay(0);
    } catch {
      setError('We could not generate your meal plan. Please try again.');
    } finally {
      setGenerating(false);
    }
  }, [adults, calorieTarget, dietaryPreference, isOffline, mealPlannerAccess, mealsPerDay, openLogin, openPro, preferences, session?.access_token, showOfflineAction, user?.id]);

  const retryEntitlementCheck = useCallback(async () => {
    setAccessCheckAttempted(true);
    await refreshEntitlement();
  }, [refreshEntitlement]);

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.dark }}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        contentContainerClassName="px-[20px] pt-lg pb-xl gap-[20px]"
      >
        <AppTopBar leftAccessory={<Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Go back" hitSlop={8} className="h-[44px] w-[44px] rounded-full border border-track bg-surface-raised items-center justify-center active:opacity-70"><Feather name="chevron-left" size={20} color={colors.text} /></Pressable>} />
        <ScreenHero eyebrow="Meal planner" headline={'Fuel your\nwhole week'} sub="Set your needs. Get five days of meals and one shopping list." />

        <View
          style={{ padding: 16, rowGap: 14 }}
          className="rounded-[24px] bg-surface"
        >
          <View>
            <Text className="font-heading-bold text-lime text-[11px] tracking-label uppercase">Plan filters</Text>
            <Text className="font-body text-muted-text text-[14px] leading-[18px] mt-xs">Choose your targets.</Text>
          </View>
          <View className="flex-row rounded-[16px] bg-surface-raised overflow-hidden">
            <DropdownTrigger icon="activity" label="Calories" value={`${calorieTarget}`} open={openFilter === 'calories'} onPress={() => setOpenFilter(openFilter === 'calories' ? null : 'calories')} />
            <DropdownTrigger icon="coffee" label="Meals" value={`${mealsPerDay} daily`} open={openFilter === 'meals'} onPress={() => setOpenFilter(openFilter === 'meals' ? null : 'meals')} divided />
            <DropdownTrigger icon="users" label="Adults" value={`${adults}`} open={openFilter === 'adults'} onPress={() => setOpenFilter(openFilter === 'adults' ? null : 'adults')} divided />
          </View>
          {openFilter === 'calories' ? <DropdownOptions options={CALORIES.map((value) => ({ value, label: `${value} kcal` }))} value={calorieTarget} onChange={(value) => { setCalorieTarget(value); setOpenFilter(null); setError(null); }} /> : null}
          {openFilter === 'meals' ? <DropdownOptions options={MEALS.map((value) => ({ value, label: `${value} meals per day` }))} value={mealsPerDay} onChange={(value) => { setMealsPerDay(value); setOpenFilter(null); setError(null); }} /> : null}
          {openFilter === 'adults' ? <DropdownOptions options={ADULTS.map((value) => ({ value, label: `${value} ${value === 1 ? 'adult' : 'adults'}` }))} value={adults} onChange={(value) => { setAdults(value); setOpenFilter(null); setError(null); }} /> : null}
          <View className="rounded-[16px] bg-surface-raised overflow-hidden"><DropdownTrigger icon="shield" label="Diet" value={DIETS.find((item) => item.value === dietaryPreference)?.label ?? 'No strict diet'} open={openFilter === 'diet'} onPress={() => setOpenFilter(openFilter === 'diet' ? null : 'diet')} /></View>
          {openFilter === 'diet' ? <DropdownOptions options={DIETS} value={dietaryPreference} onChange={(value) => { setDietaryPreference(value); setOpenFilter(null); setError(null); }} /> : null}
          <View className="gap-xs">
            <Text className="font-heading-bold text-subtle text-[10px] tracking-[0.5px] uppercase">Preferences</Text>
            <TextInput value={preferences} maxLength={300} onChangeText={(value) => { setPreferences(value); setError(null); }} placeholder="e.g. high-protein, no fish" placeholderTextColor="rgba(255,255,255,0.6)" accessibilityLabel="Other meal preferences" returnKeyType="done" onSubmitEditing={() => Keyboard.dismiss()} style={{ paddingHorizontal: 14, paddingVertical: 12 }} className="min-h-[48px] rounded-[12px] bg-surface-raised font-body text-white text-[14px]" />
          </View>
        </View>

        <View className="gap-sm">
          <InlineFormError modalTitle="Meal planner" message={isOffline ? null : error ?? (accessCheckAttempted ? entitlement.verificationMessage : null)} />
          {!user ? (
  <LimeButton label="Log in to generate" onPress={openLogin} />
) : mealPlannerAccess === false ? (
  <ProUpgradeSection
    moment={PRO_LOCKS.mealPlanner}
    source="meal_planner"
    feature="meal_planner"
    userId={user.id}
    onPress={openPro}
  />
) : mealPlannerAccess !== true ? (
  <LimeButton
    label={entitlementLoading ? 'Checking access' : 'Check access'} loadingLabel="Checking access…"
    onPress={() => void retryEntitlementCheck()}
    loading={entitlementLoading}
  />
) : (
  <LimeButton
    label={visiblePlan ? 'Regenerate meal plan' : 'Generate meal plan'} loadingLabel="Generating meal plan…"
    onPress={() => void generate()}
    loading={generating}
  />
)}
        </View>

        {visiblePlan && displayedDay ? (
          <View
            key={resultsVersion}
            style={{ padding: 16, rowGap: 20 }} className="rounded-[24px] bg-surface"
            onLayout={({ nativeEvent }) => {
              if (!revealResults.current) return;
              revealResults.current = false;
              scrollRef.current?.scrollTo({
                y: Math.max(0, nativeEvent.layout.y - 16),
                animated: true,
              });
            }}
          >
            <View className="flex-row items-center justify-between gap-sm"><Text className="font-heading-bold text-lime text-[11px] tracking-label uppercase">Your meal plan</Text><TagPill label={`${visiblePlan.plan.length} days`} tone="outline" /></View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-sm">
              {visiblePlan.plan.map((day, index) => <Pressable key={`${day.day}-${index}`} onPress={() => setSelectedDay(index)} accessibilityRole="tab" accessibilityState={{ selected: selectedDay === index }} className={`min-h-[42px] px-md items-center justify-center rounded-[12px] ${selectedDay === index ? 'bg-lime/15' : 'bg-surface-raised'}`}><Text className={`font-heading-bold text-[12px] uppercase ${selectedDay === index ? 'text-lime' : 'text-white/70'}`}>{day.day ?? `Day ${index + 1}`}</Text></Pressable>)}
            </ScrollView>
            <View className="gap-md">
              <Text className="font-heading text-white text-[27px] uppercase">{displayedDay.day ?? `Day ${selectedDay + 1}`}</Text>
              {Object.entries(displayedDay.meals ?? {})
                .sort(([a], [b]) => mealOrder(a) - mealOrder(b))
                .map(([mealType, meal]) => (
                <View key={mealType} style={{ padding: 14, rowGap: 8 }} className="rounded-[16px] bg-surface-raised">
                  <View className="flex-row items-center justify-between gap-sm"><Text className="font-heading-bold text-lime text-[10px] tracking-label uppercase">{mealType}</Text><Text className="font-body text-tertiary-text text-[13px]">{meal.prep_time ?? ''}</Text></View>
                  <Text className="font-heading-bold text-white text-[16px] leading-[22px] uppercase">{meal.name ?? 'Unavailable'}</Text>
                  <Text className="font-body text-subtle text-[14px] leading-[21px]">{meal.ingredients?.join(', ') ?? 'Ingredients not available'}</Text>
                  {meal.macros ? <Text className="font-body text-subtle text-[12px] leading-[18px] uppercase">{Object.entries(meal.macros).map(([key, value]) => `${key}: ${value}`).join('  ·  ')}</Text> : null}
                </View>
              ))}
            </View>
            {grocerySections.length ? <View className="gap-md"><Text className="font-heading text-white text-[28px] uppercase">Shopping list</Text>{grocerySections.map((section) => <View key={section.category} style={{ padding: 14, rowGap: 6 }} className="rounded-[16px] bg-surface-raised"><Text className="font-heading-bold text-lime text-[11px] tracking-label uppercase">{section.category}</Text><Text className="font-body text-subtle text-[14px] leading-[21px]">{section.items.join(', ')}</Text></View>)}</View> : null}
          </View>
        ) : user && mealPlannerAccess === true ? <Text className="font-body text-muted-text text-[14px] leading-[19px]">Your plan will appear here after you generate it.</Text> : null}
      </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function normalizeGroceryList(list: MealPlan['grocery_list']): GrocerySection[] {
  if (!Array.isArray(list) || !list.length) return [];
  return typeof list[0] === 'string' ? [{ category: 'Shopping', items: list as string[] }] : list as GrocerySection[];
}

function DropdownTrigger({ icon, label, value, divided = false, open, onPress }: { icon: keyof typeof Feather.glyphMap; label: string; value: string; divided?: boolean; open: boolean; onPress: () => void }) {
  return <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ expanded: open }} style={{ paddingHorizontal: 8, paddingVertical: 14 }} className={`flex-1 min-w-0 active:opacity-75 ${divided ? 'border-l border-track' : ''}`}><View className="flex-row items-center gap-xs"><Feather name={icon} size={14} color={colors.lime} /><Text className="font-heading-bold text-subtle text-[10px] tracking-[0.5px] uppercase">{label}</Text></View><View className="flex-row items-center gap-xs mt-xs"><Text className="font-heading-bold text-white text-[12px] leading-[17px] uppercase flex-1">{value}</Text><Feather name={open ? 'chevron-up' : 'chevron-down'} size={15} color={colors.lime} /></View></Pressable>;
}

function DropdownOptions<T extends string | number>({ options, value, onChange }: { options: readonly { value: T; label: string }[]; value: T; onChange: (value: T) => void }) {
  return <View className="rounded-[16px] bg-surface-raised overflow-hidden">{options.map((option, index) => { const selected = option.value === value; return <Pressable key={String(option.value)} onPress={() => onChange(option.value)} accessibilityRole="button" accessibilityState={{ selected }} style={{ paddingHorizontal: 14, paddingVertical: 10 }} className={`min-h-[44px] flex-row items-center justify-between active:opacity-75 ${index > 0 ? 'border-t border-track' : ''} ${selected ? 'bg-lime/10' : ''}`}><Text className={`font-heading-bold text-[13px] uppercase ${selected ? 'text-lime' : 'text-white'}`}>{option.label}</Text>{selected ? <Feather name="check" size={17} color={colors.lime} /> : null}</Pressable>; })}</View>;
}
