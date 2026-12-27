import renderMembershipSupport from '../../components/subscriptions/MembershipSupportSection';
import MessageModal from '../../components/ui/MessageModal';
import { webUrl } from '../../lib/webUrl';
import React, { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { AppState, Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useIsFocused, useNavigation, type NavigationProp } from '@react-navigation/native';
import MembershipRestoredModal from '../../components/subscriptions/MembershipRestoredModal';
import type { AppStackParamList } from '../../navigation/AppNavigator';
import subscriptionUiState from '../../lib/subscriptionUiState';
import PillButton from '../../components/ui/PillButton';
import SkeletonBlock from '../../components/skeleton/SkeletonBlock';
import { useTherapists } from '../../hooks/useTherapists';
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
  supportOpen?: boolean;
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

export default function OnboardingPlanScreen({ onComplete, onBack, saving, saveError, answersReady, purchaseRecovery, onSupport, supportOpen }: OnboardingPlanProps) {
  const focused = useIsFocused();
  const { user, signOut } = useAuth();
  const directory = useTherapists(user?.id, 'access');
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  const presented = useAnalyticsPresentation(user?.id, 'paywall_viewed', { source: upgradeSource('onboarding') });
  const { isOffline, showOfflineAction } = useNetworkStatus();
  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlan>('annual');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [dismissedRecoveryOwner, setDismissedRecoveryOwner] = useState<string | null>(null);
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
  const ui = subscriptionUiState(subscriptions, Boolean(user), isOffline, selected);
  const { active, linked, recovery, blocked, checking, offer, paid, verifiedMember: verified } = ui;
  // Recovery remains a purchase lock, even while the native payment is in flight.
  // Presentation must not turn that lock into an error screen during confirmation.
  const purchaseInProgress = subscriptions.purchasing && !linked && !blocked
    && (!active || purchaseStartedOwner.current === user?.id);
  const needsRecovery = recovery && !purchaseInProgress;
  const showActive = active && !purchaseInProgress;
  const showPlans = offer || ((purchaseInProgress || needsRecovery) && Boolean(annual || monthly));
  const paidPresentation = paid || (purchaseInProgress && selected?.trialEligibility === 'ineligible'
    && Boolean(selected.displayPrice.trim()));
  const terms = ui.trialEligible || purchaseInProgress ? trialDisclosure(selected) : null;
  useEffect(() => {
    if (!recovery) setDismissedRecoveryOwner(null);
  }, [recovery]);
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

  const trial = Boolean(terms);
  const busy = saving || ui.busy;
  const initialLoading = !busy && (subscriptions.loading || (checking && !active
    && !linked && !blocked && !recovery && subscriptions.products.length === 0));
  const optionReady = trial || paid;
  const canFinish = Boolean(user && verified && answersReady && !busy && !isOffline);
  const canPurchase = offer && answersReady && !busy && !checking && optionReady;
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
    if (focused && !subscriptions.restoreConfirmed && !subscriptions.billingPrompt && !subscriptions.notice && canFinish && user?.id && purchaseStartedOwner.current === user.id && attemptedOwner.current !== user.id) finish();
  }, [focused, canFinish, user?.id, finish, subscriptions.restoreConfirmed, subscriptions.billingPrompt, subscriptions.notice]);

  const feedback = saveError || linkError || (!linked ? subscriptions.actionError : null);
  const recoveryMessage = feedback || subscriptions.notice
    || "We couldn't confirm your purchase yet. Check your membership before subscribing again.";
  const showRecoveryNotice = needsRecovery && dismissedRecoveryOwner !== user?.id;
  const openLegal = (path: string) => {
    setLinkError(null);
    void Linking.openURL('https://www.dadhealth.co.uk/' + path).catch(() => {
      setLinkError('Could not open this link. Please check your connection.');
    });
  };
  const confirmPurchase = (explicitRestore: boolean) => {
    if (isOffline) showOfflineAction('subscriptions');
    else {
      setDismissedRecoveryOwner(null);
      void subscriptions.restore(explicitRestore);
    }
  };

  return (
    <SafeAreaView onLayout={presented} edges={['bottom']} className="flex-1 bg-dark">
      <ScrollView showsVerticalScrollIndicator={false} contentContainerClassName="px-lg pt-md pb-lg gap-md">
        <View className="flex-row gap-xs mb-sm">
          {[1, 2, 3, 4].map(segment => <View key={segment} className="h-[6px] flex-1 rounded-full bg-lime" />)}
        </View>
        {initialLoading ? <OnboardingPlanSkeleton /> : <>
        <View className="gap-xs">
          <Text accessibilityRole="header" className="font-heading text-white text-[36px] leading-[38px] uppercase">
            {linked ? 'Already subscribed?' : blocked ? 'Check your membership' : showActive ? (verified ? 'Your membership is active' : 'Checking your membership') : trial ? 'Start your 7-day' : paidPresentation || needsRecovery ? 'Choose your membership' : 'Choose your Dad Health plan'}
            {!showActive && trial ? <Text className="text-lime">{'\nFree trial'}</Text> : null}
          </Text>
          {!showActive && trial ? <Text className="font-body text-muted-text text-[15px] leading-[21px]">Everything in Dad Health, free for 7 days. Cancel any time.</Text> : null}
        </View>

        {linked || blocked ? (
          <Text className="font-body text-white text-[15px] leading-[21px]">{ui.message}</Text>
        ) : <View className="rounded-[24px] bg-lime p-lg gap-sm">
          <Text className="font-heading-bold text-dark text-[20px] uppercase">
            {trial && !showActive ? 'Your free trial includes' : 'Your Dad Health experience includes'}
          </Text>
          {BENEFITS.map(benefit => (
            <View key={benefit} className="flex-row items-start gap-sm">
              <Feather name="check" size={17} color={colors.dark} />
              <Text className="flex-1 font-body-semibold text-dark text-[14px] leading-[19px]">{benefit}</Text>
            </View>
          ))}
        </View>}

        {showPlans ? (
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
                    <Text className="font-heading-bold text-white text-[25px]">{product?.displayPrice || 'Price unavailable'}</Text>
                    {product?.displayPrice ? <Text className="font-body text-muted-text text-[12px]">{plan === 'annual' ? 'a year' : 'a month'}</Text> : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
        ) : showActive ? <Text className="font-body text-white text-[15px] leading-[21px]">{verified ? 'Your access is verified. Continue to finish your setup.' : 'Checking your existing access. Do not purchase again.'}</Text> : null}

        {!checking && !busy && (Boolean(subscriptions.statusError) || (offer && !optionReady) || isOffline) ? (
          <View className="rounded-card bg-card p-md gap-sm">
            <Text accessibilityRole="alert" className="font-body text-white text-[14px]">
              {isOffline ? 'Reconnect to load your options.' : subscriptions.statusError ? 'We could not confirm your membership. Please try again.' : !subscriptions.storeSupported ? 'Subscriptions are unavailable on this device.' : 'We could not load a confirmed subscription offer.'}
            </Text>
            {!isOffline && (subscriptions.statusError || subscriptions.storeSupported) ? <PillButton label={subscriptions.statusError ? "Try again" : "Reload subscription options"} variant="secondary" onPress={() => void subscriptions.retry()} /> : null}
          </View>
        ) : null}
        {!busy && focused && !supportOpen && !subscriptions.billingPrompt && !subscriptions.restoreConfirmed ? (
          <MessageModal title={saveError ? 'Finish setup' : needsRecovery ? 'Check your membership' : 'Membership'}
            message={needsRecovery ? (showRecoveryNotice ? recoveryMessage : linkError) : feedback || subscriptions.notice}
            onDismissed={() => {
              if (needsRecovery && user?.id) setDismissedRecoveryOwner(user.id);
              setLinkError(null);
              subscriptions.dismissNotice();
            }} />
        ) : null}
        {!answersReady ? <Text accessibilityRole="alert" className="font-body text-white">Your setup answers are unavailable. Go Back to review them.</Text> : null}

        {!showActive && trial && terms ? (
          <Text className="font-body text-muted-text text-[12px] leading-[17px] text-center">
            {'7 days free, then ' + terms.price + ' a ' + terms.period + '. Payment details required. Trial ends ' + terms.trialEndsOn + '; first payment ' + terms.firstPaymentOn + ' unless cancelled. Renews automatically. Cancel any time in your phone’s subscription settings.'}
          </Text>
        ) : !showActive && paidPresentation && selected ? (
          <Text className="font-body text-muted-text text-[12px] leading-[17px] text-center">
            {selected.displayPrice + (selectedPlan === 'annual' ? ' a year' : ' a month') + ', billed immediately. Renews automatically until cancelled. No free trial is available for this account and plan.'}
          </Text>
        ) : null}
        {!active && !checking && ui.canManage ? (
          <PillButton label="Manage existing subscription" variant="secondary"
            disabled={busy || isOffline}
            onPress={() => void subscriptions.manage()} />
        ) : null}
        {needsRecovery && !busy ? (
          <Text className="font-body text-muted-text text-[14px] leading-[20px] text-center">Check your purchase before subscribing again.</Text>
        ) : null}
        {linked ? (
          <PillButton label="Switch account" disabled={busy} onPress={() => void signOut()} />
        ) : blocked && !isOffline && !subscriptions.statusError ? (
          <PillButton label="Check membership" disabled={busy || checking} onPress={() => void subscriptions.retry('membership')} />
        ) : showActive || needsRecovery || purchaseInProgress || optionReady ? <PillButton
          label={showActive ? (saveError ? 'Finish setup' : 'Continue') : needsRecovery ? 'Check purchase' : trial ? 'Start my free trial' : 'Subscribe'}
          disabled={showActive ? !canFinish : needsRecovery ? busy || checking || isOffline : !canPurchase}
          loading={saving || subscriptions.purchasing || subscriptions.restoring}
          loadingLabel={saving ? 'Finishing setup…' : 'Confirming purchase…'}
          onPress={() => {
            if (showActive) finish();
            else if (needsRecovery && !busy && !checking) confirmPurchase(false);
            else if (canPurchase) {
              setDismissedRecoveryOwner(null);
              purchaseStartedOwner.current = user?.id;
              void subscriptions.purchase(selectedPlan, 'button');
            }
          }}
        /> : null}
        {linked || blocked || needsRecovery || subscriptions.statusError ? (
          <>
            <Pressable
            accessibilityRole="link"
            accessibilityLabel="Account settings"
            className="min-h-[44px] self-center justify-center"
            onPress={() => navigation.navigate('RecoverySettings')}
          >
            <Text className="font-body-semibold text-subtle underline">
              Account settings
            </Text>
          </Pressable>
            <Pressable accessibilityRole="link" className="min-h-[44px] justify-center self-center"
              onPress={() => void Linking.openURL(`${webUrl}/support`).catch(() => setLinkError('Email hello@dadhealth.co.uk for help.'))}>
              <Text className="font-body text-muted-text underline">Contact support</Text>
            </Pressable>
          </>
        ) : null}
        </>}
        <PillButton label="Back" variant="secondary" disabled={busy} onPress={onBack} />
        {!initialLoading && subscriptions.storeSupported && !active && !recovery ? (
          <Pressable accessibilityRole="button" disabled={busy || checking} className="min-h-[44px] justify-center self-center" onPress={() => confirmPurchase(true)}>
            <Text className="font-heading-bold text-lime text-[14px] uppercase">Restore purchases</Text>
          </Pressable>
        ) : null}
        {renderMembershipSupport({
          setup: true,
          busy: busy,
          onDirectory: user && directory.allowed === true
            ? () => navigation.navigate('TherapistDirectory')
            : undefined,
          onSupport: onSupport,
        })}
        <View className="flex-row flex-wrap justify-center gap-md">
          <Pressable accessibilityRole="link" onPress={() => openLegal('terms')} className="min-h-[44px] justify-center"><Text className="font-body text-muted-text underline">Terms</Text></Pressable>
          <Pressable accessibilityRole="link" onPress={() => openLegal('privacy')} className="min-h-[44px] justify-center"><Text className="font-body text-muted-text underline">Privacy</Text></Pressable>
          <Pressable accessibilityRole="link" onPress={() => openLegal('eula')} className="min-h-[44px] justify-center"><Text className="font-body text-muted-text underline">EULA</Text></Pressable>

        </View>
      </ScrollView>
      {subscriptions.billingPrompt && !subscriptions.restoreConfirmed && focused && !supportOpen ? (
        <MembershipRestoredModal
          supportUrl={webUrl + '/support'}
          onDismissed={subscriptions.dismissBillingPrompt}
        />
      ) : null}
      {subscriptions.restoreConfirmed && focused && !supportOpen ? (
        <MembershipRestoredModal onDismissed={() => {
          if (subscriptions.dismissRestore()) finish();
        }} />
      ) : null}
    </SafeAreaView>
  );
}

function OnboardingPlanSkeleton() {
  return (
    <View accessible accessibilityLabel="Loading membership options" accessibilityLiveRegion="polite" className="gap-md">
      <View className="gap-xs">
        <SkeletonBlock width="94%" height={36} radius={8} />
        <SkeletonBlock width="65%" height={36} radius={8} />
        <SkeletonBlock width="85%" height={16} radius={6} />
      </View>
      <View className="rounded-[24px] bg-card p-lg gap-sm">
        <SkeletonBlock width="85%" height={22} radius={6} />
        {BENEFITS.map(benefit => (
          <View key={benefit} className="flex-row items-center gap-sm">
            <SkeletonBlock width={17} height={17} radius={6} />
            <View className="flex-1"><SkeletonBlock width="92%" height={19} radius={6} /></View>
          </View>
        ))}
      </View>
      <SkeletonBlock height={72} radius={16} />
      <SkeletonBlock height={72} radius={16} />
      <SkeletonBlock height={16} radius={6} />
      <SkeletonBlock width="85%" height={16} radius={6} />
      <SkeletonBlock height={52} radius={26} />
    </View>
  );
}
