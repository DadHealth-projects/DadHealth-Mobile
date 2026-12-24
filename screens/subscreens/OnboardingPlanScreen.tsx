import React, { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { AppState, Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import PillButton from '../../components/ui/PillButton';
import { useAuth } from '../../contexts/AuthContext';
import { useNetworkStatus } from '../../contexts/NetworkContext';
import { useNativeSubscriptions } from '../../hooks/useNativeSubscriptions';
import { refreshDashboardForUser } from '../../hooks/useDashboard';
import { trialDisclosure, type SubscriptionPlan } from '../../lib/nativeSubscriptions';
import { colors } from '../../theme';
import { useAnalyticsPresentation } from '../../hooks/useAnalyticsPresentation';
import { upgradeSource } from '../../lib/analyticsContract';

export type OnboardingPlanProps = {
  onComplete: () => Promise<void>;
  onBack: () => void;
  saving: boolean;
  saveError: string | null;
  answersReady: boolean;
  purchaseRecovery: { current: boolean };
  onSupport: () => void;
};

const BENEFITS = [
  'Your Dad Health Score and daily check-ins',
  'Sunday report with next-week tips',
  'Personalised 7-day Mind Plan',
  'AI workout generator',
  'Full workout library and plans',
  'Meal planner and shopping lists',
  'Cook Together recipes',
  'Dad Days ideas for your kids’ ages',
  'Community threads and Dad Circles',
  'Automatic weekly streak freeze',
];

export default function OnboardingPlanScreen({ onComplete, onBack, saving, saveError, answersReady, purchaseRecovery, onSupport }: OnboardingPlanProps) {
  const { user } = useAuth();
  const presented = useAnalyticsPresentation(user?.id, 'paywall_viewed', { source: upgradeSource('onboarding') });
  const { isOffline, showOfflineAction } = useNetworkStatus();
  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlan>('annual');
  const [linkError, setLinkError] = useState<string | null>(null);
  const attemptedOwner = useRef<string | undefined>(undefined);
  const purchaseStartedOwner = useRef<string | undefined>(undefined);
  const finishRunning = useRef(false);
  const refreshEntitlement = useCallback(() => {
    if (user?.id) void refreshDashboardForUser(user.id);
  }, [user?.id]);
  const subscriptions = useNativeSubscriptions(user?.id, refreshEntitlement, purchaseRecovery);
  const selected = subscriptions.products.find(product => product.plan === selectedPlan);
  const annual = subscriptions.products.find(product => product.plan === 'annual');
  const monthly = subscriptions.products.find(product => product.plan === 'monthly');
  const terms = trialDisclosure(selected);
  const [, refreshTrialTerms] = useReducer((tick: number) => tick + 1, 0);
  const validUntil = terms?.validUntil ?? null;

  useEffect(() => {
    if (validUntil === null) return;
    const timer = setTimeout(refreshTrialTerms, Math.max(0, validUntil - Date.now()) + 1000);
    const resume = AppState.addEventListener('change', next => {
      if (next === 'active') refreshTrialTerms();
    });
    return () => { clearTimeout(timer); resume.remove(); };
  }, [validUntil]);

  const active = subscriptions.status?.isPro === true;
  const trial = subscriptions.storeAvailable && selected?.trialEligibility === 'eligible' && selected.hasSevenDayTrial && Boolean(terms);
  const paid = selected?.trialEligibility === 'ineligible';
  const busy = saving || subscriptions.purchasing || subscriptions.restoring || subscriptions.managing;
  const checking = subscriptions.loading || subscriptions.statusLoading || subscriptions.catalogLoading;
  const pending = subscriptions.notice === 'Your purchase is pending approval from the store.';
  const recovery = subscriptions.purchaseCheckRequired || pending;
  const optionReady = subscriptions.storeAvailable && Boolean(selected?.displayPrice.trim()) && (trial || paid);
  const verified = active && subscriptions.statusConfirmed && !subscriptions.statusLoading && !subscriptions.statusError;
  const canFinish = Boolean(user && verified && answersReady && !busy && !isOffline);
  const canPurchase = Boolean(user && answersReady && !busy && !checking && !recovery && !isOffline
    && !subscriptions.statusError && subscriptions.status?.canPurchase === true && optionReady);
  const ukSaving = /^(£|GBP\s*)49\.99$/.test(annual?.displayPrice ?? '')
    && /^(£|GBP\s*)6\.99$/.test(monthly?.displayPrice ?? '');

  const finish = useCallback(() => {
    if (!canFinish || finishRunning.current || !user?.id) return;
    attemptedOwner.current = user.id;
    finishRunning.current = true;
    void onComplete().finally(() => { finishRunning.current = false; });
  }, [canFinish, user?.id, onComplete]);

  // Server confirmation, not the store's success message, unlocks the app.
  // Try the final profile save once. A failed save gets a Finish setup button,
  // never another payment or an automatic save loop.
  useEffect(() => {
    if (canFinish && user?.id && purchaseStartedOwner.current === user.id && attemptedOwner.current !== user.id) finish();
  }, [canFinish, user?.id, finish]);

  const openLegal = (path: string) => {
    setLinkError(null);
    void Linking.openURL('https://www.dadhealth.co.uk/' + path).catch(() => {
      setLinkError('Could not open this link. Please check your connection.');
    });
  };
  const confirmPurchase = () => {
    if (isOffline) showOfflineAction('subscriptions');
    else void subscriptions.restore();
  };

  return (
    <SafeAreaView onLayout={presented} edges={['bottom']} className="flex-1 bg-dark">
      <ScrollView showsVerticalScrollIndicator={false} contentContainerClassName="px-lg pt-md pb-lg gap-md">
        <View className="flex-row gap-xs mb-sm">
          {[1, 2, 3, 4].map(segment => <View key={segment} className="h-[6px] flex-1 rounded-full bg-lime" />)}
        </View>
        <View className="gap-xs">
          <Text accessibilityRole="header" className="font-heading text-white text-[36px] leading-[38px] uppercase">
            {active ? (verified ? 'Your membership is active' : 'Checking your membership') : trial ? 'Start your 7-day' : paid ? 'Choose your membership' : 'Choose your Dad Health plan'}
            {!active && trial ? <Text className="text-lime">{'\nFree trial'}</Text> : null}
          </Text>
          {!active && trial ? <Text className="font-body text-muted-text text-[15px] leading-[21px]">Everything in Dad Health, free for 7 days. Cancel any time.</Text> : null}
        </View>

        <View className="rounded-[24px] bg-lime p-lg gap-sm">
          <Text className="font-heading-bold text-dark text-[20px] uppercase">
            {trial && !active ? 'Your free trial includes' : 'Your Dad Health experience includes'}
          </Text>
          {BENEFITS.map(benefit => (
            <View key={benefit} className="flex-row items-start gap-sm">
              <Feather name="check" size={17} color={colors.dark} />
              <Text className="flex-1 font-body-semibold text-dark text-[14px] leading-[19px]">{benefit}</Text>
            </View>
          ))}
        </View>

        {!active ? (
          <View className="gap-sm">
            {(['annual', 'monthly'] as const).map(plan => {
              const product = plan === 'annual' ? annual : monthly;
              const checked = selectedPlan === plan;
              return (
                <Pressable key={plan} accessibilityRole="radio" accessibilityState={{ checked, disabled: busy || recovery }}
                  onPress={() => setSelectedPlan(plan)} disabled={busy || recovery}
                  className={'min-h-[72px] flex-row items-center justify-between gap-md rounded-[16px] border-[2px] px-md py-sm ' + (checked ? 'border-lime bg-lime/10' : 'border-border bg-card')}>
                  <View className="flex-1 gap-xs">
                    <Text className="font-heading-bold text-white text-[21px] uppercase">{plan === 'annual' ? 'Yearly' : 'Monthly'}</Text>
                    {plan === 'annual' && ukSaving ? <Text className="font-body-semibold text-lime text-[12px]">BEST VALUE · SAVE 40%</Text> : null}
                  </View>
                  <View className="items-end shrink-0">
                    <Text className="font-heading-bold text-white text-[25px]">{product?.displayPrice || ''}</Text>
                    {product?.displayPrice ? <Text className="font-body text-muted-text text-[12px]">{plan === 'annual' ? 'a year' : 'a month'}</Text> : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
        ) : <Text className="font-body text-white text-[15px] leading-[21px]">{verified ? 'Your access is verified. Continue to finish your setup.' : 'Checking your existing access. Do not purchase again.'}</Text>}

        {!checking && !busy && (Boolean(subscriptions.statusError) || (!active && !optionReady && !recovery)) ? (
          <View className="rounded-card bg-card p-md gap-sm">
            <Text accessibilityRole="alert" className="font-body text-white text-[14px]">
              {isOffline ? 'Reconnect to load your options.' : subscriptions.statusError ? 'We could not confirm your membership. Please try again.' : !subscriptions.storeSupported ? 'Subscriptions are unavailable on this device.' : 'We could not load a confirmed subscription offer.'}
            </Text>
            {!isOffline && (subscriptions.statusError || subscriptions.storeSupported) ? <PillButton label={subscriptions.statusError ? "Try again" : "Reload subscription options"} variant="secondary" onPress={() => void subscriptions.retry()} /> : null}
          </View>
        ) : null}
        {subscriptions.actionError || saveError || linkError ? (
          <Text accessibilityRole="alert" className="font-body text-[#F87171] text-[14px]">{saveError || subscriptions.actionError || linkError}</Text>
        ) : null}
        {subscriptions.notice ? <Text accessibilityLiveRegion="polite" className="font-body text-white text-[14px]">{subscriptions.notice}</Text> : null}
        {!answersReady ? <Text accessibilityRole="alert" className="font-body text-white">Your setup answers are unavailable. Go Back to review them.</Text> : null}

        {!active && trial && terms ? (
          <Text className="font-body text-muted-text text-[12px] leading-[17px] text-center">
            {'7 days free, then ' + terms.price + ' a ' + terms.period + '. Payment details required. Trial ends ' + terms.trialEndsOn + '; first payment ' + terms.firstPaymentOn + ' unless cancelled. Renews automatically. Cancel any time in your phone’s subscription settings.'}
          </Text>
        ) : !active && paid && selected ? (
          <Text className="font-body text-muted-text text-[12px] leading-[17px] text-center">
            {selected.displayPrice + (selectedPlan === 'annual' ? ' a year' : ' a month') + ', billed immediately. Renews automatically until cancelled. No free trial is available for this account and plan.'}
          </Text>
        ) : null}
        {!active && !checking && !recovery && subscriptions.statusConfirmed
          && !subscriptions.statusError && subscriptions.status?.canPurchase === false ? (
          <PillButton label="Manage existing subscription" variant="secondary"
            disabled={busy || isOffline}
            onPress={() => void subscriptions.manage()} />
        ) : null}
        <PillButton
          label={active ? (saveError ? 'Finish setup' : 'Continue') : recovery ? 'Check purchase' : trial ? 'Start my free trial' : paid ? 'Subscribe' : 'Subscription options unavailable'}
          disabled={active ? !canFinish : recovery ? busy || checking || isOffline : !canPurchase}
          loading={saving || subscriptions.purchasing || subscriptions.restoring}
          loadingLabel={saving ? 'Finishing setup…' : 'Confirming purchase…'}
          onPress={() => {
            if (active) finish();
            else if (recovery && !busy && !checking) confirmPurchase();
            else if (canPurchase) {
              purchaseStartedOwner.current = user?.id;
              void subscriptions.purchase(selectedPlan, 'button');
            }
          }}
        />
        <PillButton label="Back" variant="secondary" disabled={busy} onPress={onBack} />
        {subscriptions.storeSupported && !active && !recovery ? (
          <Pressable accessibilityRole="button" disabled={busy || checking} className="min-h-[44px] justify-center self-center" onPress={confirmPurchase}>
            <Text className="font-heading-bold text-lime text-[14px] uppercase">Restore purchases</Text>
          </Pressable>
        ) : null}
        <View className="flex-row flex-wrap justify-center gap-md">
          <Pressable accessibilityRole="link" onPress={() => openLegal('terms')} className="min-h-[44px] justify-center"><Text className="font-body text-muted-text underline">Terms</Text></Pressable>
          <Pressable accessibilityRole="link" onPress={() => openLegal('privacy')} className="min-h-[44px] justify-center"><Text className="font-body text-muted-text underline">Privacy</Text></Pressable>
          <Pressable accessibilityRole="link" onPress={() => openLegal('eula')} className="min-h-[44px] justify-center"><Text className="font-body text-muted-text underline">EULA</Text></Pressable>
          <Pressable accessibilityRole="button" onPress={onSupport} className="min-h-[44px] justify-center"><Text className="font-body text-muted-text underline">Free support</Text></Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
