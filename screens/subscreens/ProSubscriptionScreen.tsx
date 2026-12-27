import renderMembershipSupport from '../../components/subscriptions/MembershipSupportSection';
import MessageModal from '../../components/ui/MessageModal';
import { webUrl } from '../../lib/webUrl';
import ButtonLoadingLine from '../../components/ui/ButtonLoadingLine';
import { useNotificationPresentation } from '../../contexts/NotificationInboxContext';
import React, { useCallback, useEffect, useMemo, useReducer, useState } from 'react';
import subscriptionUiState from '../../lib/subscriptionUiState';
import { Alert, AppState, Linking, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { useRoute, useNavigation, useIsFocused, type NavigationProp } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';

import CancellationFlow, { CancellationScheduled, isScheduledAppleMembership } from '../../components/subscriptions/CancellationFlow';
import CrisisSupportSheet from '../../components/CrisisSupportSheet';
import MembershipRestoredModal from '../../components/subscriptions/MembershipRestoredModal';
import SkeletonBlock from '../../components/skeleton/SkeletonBlock';
import { useTherapists } from '../../hooks/useTherapists';
import { useAuth } from '../../contexts/AuthContext';
import { useNetworkStatus } from '../../contexts/NetworkContext';
import { refreshDashboardForUser } from '../../hooks/useDashboard';
import { useNativeSubscriptions } from '../../hooks/useNativeSubscriptions';
import { trialDisclosure, type SubscriptionPlan } from '../../lib/nativeSubscriptions';
import type { AppStackParamList } from '../../navigation/AppNavigator';
import { useAnalyticsPresentation } from '../../hooks/useAnalyticsPresentation';
import { upgradeSource } from '../../lib/analyticsContract';
import { colors } from '../../theme';

const THIS_WEEK_FEATURES = [
  'Understand what is shaping your Mind, Body and Bond scores',
  'See your weekly trends and personalised insights',
  'Get workouts, Dad Days and plans built around your life',
] as const;

export default function ProSubscriptionScreen({
  membershipRecovery = false,
  onMembershipVerified,
}: {
  membershipRecovery?: boolean;
  onMembershipVerified?: (owner: string, periodEnd: string | null) => void;
} = {}) {
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  const { user, signOut } = useAuth();
  const directory = useTherapists(user?.id, 'access');
  const canDismiss = !membershipRecovery && navigation.canGoBack();
  const route = useRoute();
  const contextualBenefit = (route.params as { context?: string } | undefined)?.context?.trim();
  const presented = useAnalyticsPresentation(user?.id, 'paywall_viewed', { source: upgradeSource((route.params as {source?:string} | undefined)?.source) });
  const { isOffline, showOfflineAction } = useNetworkStatus();
  const [cancellationOwner, setCancellationOwner] = useState<string | null>(null);
  const [supportOpen, setSupportOpen] = useState(false);
  useEffect(() => { setCancellationOwner(null); setSupportOpen(false); }, [user?.id]);
  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlan>('annual');
  const refreshEntitlement = useCallback(() => {
    if (user?.id) void refreshDashboardForUser(user.id);
  }, [user?.id]);
  const purchaseRecovery = useMemo(() => ({ current: false }), [user?.id]);
  const subscriptions = useNativeSubscriptions(user?.id, refreshEntitlement, purchaseRecovery);
  const selectedProduct = subscriptions.products.find((product) => product.plan === selectedPlan);
  const ui = subscriptionUiState(subscriptions, Boolean(user), isOffline, selectedProduct);
  const { checking, canManage, linked, blocked, recovery } = ui;
  const focused = useIsFocused();
  const verified = membershipRecovery && focused && !supportOpen && !subscriptions.restoreConfirmed
    && !subscriptions.billingPrompt && !subscriptions.notice
    && ui.verifiedMember && !subscriptions.loading && !ui.busy
    && (!subscriptions.actionError || subscriptions.actionErrorCode === 'already_linked');

  const periodEnd = subscriptions.status?.currentPeriodEnd ?? null;

  useEffect(() => {
    if (verified && user?.id) {
      onMembershipVerified?.(user.id, periodEnd);
    }
  }, [verified, user?.id, periodEnd, onMembershipVerified]);

  // Recalculated on every render from the current time; the effect below forces
  // a render when the shown dates expire or the app returns to the foreground.
  const [, refreshTrialTerms] = useReducer((tick: number) => tick + 1, 0);
  const trialTerms = ui.trialEligible ? trialDisclosure(selectedProduct) : null;
  const trialAvailable = subscriptions.storeAvailable && Boolean(trialTerms);
  const trialTermsValidUntil = trialTerms?.validUntil ?? null;
  useEffect(() => {
    if (trialTermsValidUntil === null) return;
    const timer = setTimeout(refreshTrialTerms, Math.max(0, trialTermsValidUntil - Date.now()) + 1000);
    const resume = AppState.addEventListener('change', (next) => { if (next === 'active') refreshTrialTerms(); });
    return () => { clearTimeout(timer); resume.remove(); };
  }, [trialTermsValidUntil]);
  const optionReady = trialAvailable || ui.paid;
  const providerLabel = providerName(subscriptions.status?.primaryProvider ?? null);
  const manualAccess = subscriptions.status?.primaryProvider === 'manual';
  const trialAccess = subscriptions.status?.status === 'trialing' && !manualAccess;
  const periodLabel = membershipPeriodLabel(subscriptions.status?.currentPeriodEnd);
  const planLabel = subscriptions.status?.plan === 'monthly' ? 'Monthly'
    : subscriptions.status?.plan === 'annual' ? 'Annual' : null;
  const multipleProviders = new Set(subscriptions.status?.activeProviders ?? []).size > 1;
  useNotificationPresentation(!checking && Boolean(subscriptions.status) && !subscriptions.statusError, !checking && Boolean(subscriptions.statusError), 'plan');
  const feedbackAllowed = focused && !supportOpen && !subscriptions.billingPrompt && !subscriptions.restoreConfirmed;
  const displayError = linked || !feedbackAllowed ? null : subscriptions.actionError;
  // Wait for the initial owner-scoped status and catalogue together. A later
  // background refresh must not hide an already populated plan screen.
  const showInitialSkeleton = Boolean(user) && (
    subscriptions.loading
    || (checking && !subscriptions.status)
    || (subscriptions.membershipLoading && subscriptions.status?.isPro === true
      && subscriptions.status.primaryProvider === 'apple'
      && !multipleProviders
      && subscriptions.memberships === null
      && !subscriptions.membershipError
      && !subscriptions.statusError)
  );
  const showPlanOptions = !showInitialSkeleton && (ui.offer || !user);

  const showCatalogRecovery = Boolean(user)
    && subscriptions.storeSupported
    && !checking
    && !subscriptions.loading
    && !subscriptions.statusError
    && !subscriptions.purchasing
    && !subscriptions.restoring
    && !subscriptions.managing
    && !isOffline
    && !optionReady;

  const planCopy = useMemo(() => ({
    monthly: {
      price: subscriptions.products.find((item) => item.plan === 'monthly')?.displayPrice ?? null,
      suffix: 'per month',
    },
    annual: {
      price: subscriptions.products.find((item) => item.plan === 'annual')?.displayPrice ?? null,
      suffix: 'per year',
    },
  }), [subscriptions.products]);

  const scheduledMembership = subscriptions.status?.primaryProvider === 'apple'
    && !multipleProviders && subscriptions.memberships?.length === 1
    ? subscriptions.memberships[0] : undefined;

  // Keep verified cancellation content visible during background refresh.
  if (canDismiss && !subscriptions.restoreConfirmed && user && subscriptions.status?.isPro === true
    && isScheduledAppleMembership(scheduledMembership)) return (
    <CancellationScheduled subscription={scheduledMembership!} busy={subscriptions.managing}
      error={subscriptions.actionError} offline={isOffline} onBack={() => { if (navigation.canGoBack()) navigation.goBack(); }}
      onManage={() => void subscriptions.manage(scheduledMembership!.id)} />
  );

  if (!subscriptions.restoreConfirmed && user && cancellationOwner === user.id) return (
    <CancellationFlow key={user.id} owner={user.id} subscriptions={subscriptions.memberships}
      loading={subscriptions.membershipLoading} loadError={subscriptions.membershipError}
      refresh={subscriptions.retryMembership} manage={subscriptions.manage}
      returnState={subscriptions.returnState} offline={isOffline} onClose={() => setCancellationOwner(null)} />
  );

  return (
    <SafeAreaView onLayout={presented} edges={['top', 'bottom']} className="flex-1 bg-dark">
      <ScrollView showsVerticalScrollIndicator={false} contentContainerClassName="px-[20px] pt-sm pb-lg gap-[16px]">
        {canDismiss ? <Pressable
          onPress={() => { if (navigation.canGoBack()) navigation.goBack(); }}
          accessibilityRole="button"
          accessibilityLabel="Close membership"
          className="h-[44px] w-[44px] items-center justify-center self-start active:opacity-70"
        >
          <View className="h-[44px] w-[44px] rounded-full border border-track bg-surface-raised items-center justify-center">
            <Feather name="chevron-left" size={20} color={colors.lime} />
          </View>
        </Pressable> : null}

        {showInitialSkeleton ? (
          <SubscriptionSkeleton featureCount={new Set([
            ...(contextualBenefit ? [contextualBenefit] : []),
            ...THIS_WEEK_FEATURES,
          ]).size} />
        ) : user && subscriptions.status?.isPro === true
          && subscriptions.status.primaryProvider === 'apple'
          && !multipleProviders
          && subscriptions.memberships === null ? (
          <ProHeader
            title="Dad Health membership"
            description="Your membership details are temporarily unavailable."
          />
        ) : subscriptions.status?.isPro === true ? (
          <>
            <ProHeader
              title={trialAccess ? 'Trial active' : 'Membership active'}
              description={manualAccess ? 'Membership provided by Dad Health.' : trialAccess
                ? 'Your free trial includes everything in Dad Health.'
                : 'You have full access to Dad Health.'}
            />
            {!trialAccess ? (
              <View style={{ borderCurve: 'continuous' }} className="rounded-[24px] bg-surface p-[20px] flex-row gap-md">
                <View className="h-[40px] w-[40px] rounded-full bg-olive-tint items-center justify-center">
                  <Feather name="check" size={20} color={colors.lime} />
                </View>
                <View className="flex-1 gap-xs">
                  <Text className="font-heading text-white text-[22px] leading-[25px] uppercase">Everything is unlocked</Text>
                  <Text className="font-body text-subtle text-[14px] leading-[21px]">Your membership includes every Dad Health feature.</Text>
                </View>
              </View>
            ) : null}
            <View style={{ borderCurve: 'continuous' }} className="rounded-[24px] bg-surface p-[20px] gap-md">
              <MembershipRow icon="user" label="Membership" value={trialAccess ? 'Free trial' : 'Active'} />
              {manualAccess ? (
                <MembershipRow icon="shield" label="Access type" value="Provided by Dad Health" />
              ) : (
                <>
                  {planLabel ? <MembershipRow icon="calendar" label="Plan" value={planLabel} /> : null}
                  {providerLabel ? <MembershipRow icon="credit-card" label="Billed through" value={providerLabel} /> : null}
                  {periodLabel ? <MembershipRow icon="calendar" label="Current period ends" value={periodLabel} /> : null}
                </>
              )}
            </View>
            {multipleProviders ? (
              <Text className="font-body text-subtle text-[14px] leading-[20px]">Another active subscription may exist with a different provider.</Text>
            ) : null}
            {canManage ? (
              <ProAction outlined label="Manage subscription" loadingLabel="Opening…" loading={subscriptions.managing}
                disabled={subscriptions.purchasing || subscriptions.restoring}
                onPress={() => isOffline ? showOfflineAction('subscriptions') : void subscriptions.manage()} />
            ) : null}
            {user && (subscriptions.status.primaryProvider === 'apple' || subscriptions.status.activeProviders.includes('apple'))
              && ['active', 'trialing', 'grace_period'].includes(subscriptions.status.status ?? '') ? (
              <Pressable onPress={() => setCancellationOwner(user.id)} accessibilityRole="button" accessibilityLabel="Cancel subscription" className="min-h-[48px] self-center justify-center px-md active:opacity-70">
                <Text className="font-heading-bold text-danger text-[14px] tracking-[1.5px] uppercase">Cancel subscription</Text>
              </Pressable>
            ) : null}
            {subscriptions.managedId && subscriptions.returnState !== 'idle' ? (
              <View className="gap-sm">
                <Text className="font-body text-subtle text-[14px] leading-[20px]">{subscriptions.returnState === 'refreshed'
                  ? 'Membership refreshed. See your provider for subscription details.'
                  : 'Cancellation is not yet confirmed. Check your provider for the latest status.'}</Text>
                {subscriptions.returnState === 'unknown' ? <Pressable onPress={() => void subscriptions.retryMembership()} disabled={isOffline} accessibilityRole="button" accessibilityLabel="Refresh membership status">
                  <Text className="font-heading-bold text-lime text-[14px] tracking-[1.5px] uppercase">Try again</Text>
                </Pressable> : null}

              </View>
            ) : null}
            {trialAccess ? (
              <View style={{ borderCurve: 'continuous' }} className="rounded-[20px] bg-olive-tint p-md flex-row items-center gap-sm">
                <Feather name="info" size={20} color={colors.lime} />
                <Text className="font-body text-white text-[14px] leading-[21px] flex-1">All features are included during your trial.</Text>
              </View>
            ) : null}
          </>
        ) : linked || recovery || blocked ? (
          <>
            <ProHeader title={linked ? 'Already subscribed?' : 'Check your membership'} description={ui.message} />
            {linked ? (
              <ProAction label="Switch account" disabled={ui.busy} onPress={() => void signOut()} />
            ) : !subscriptions.statusError && !isOffline ? (
              <ProAction
                label="Check membership"
                disabled={ui.busy || checking}
                onPress={() => recovery ? void subscriptions.restore(false) : void subscriptions.retry('membership')}
              />
            ) : null}
          </>
        ) : showPlanOptions ? (
          <>
            <ProHeader free title="Choose your plan" description="Monthly and annual membership include the same features." />
            <View
              style={{ borderCurve: 'continuous', padding: 12, gap: 4 }}
              className="rounded-[24px] bg-surface"
            >
              {[...new Set([
                ...(contextualBenefit ? [contextualBenefit] : []),
                ...THIS_WEEK_FEATURES,
              ])].map((feature) => {
                const highlighted = feature === contextualBenefit;

                return (
                  <View
                    key={feature}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 12,
                      gap: 12,
                      borderRadius: 16,
                    }}
                    className={`flex-row items-start ${highlighted ? 'bg-olive-tint' : ''}`}
                  >
                    <View className="h-[24px] w-[24px] rounded-full bg-olive-tint items-center justify-center">
                      <Feather name="check" size={14} color={colors.lime} />
                    </View>
                    <Text className={`text-[15px] leading-[22px] flex-1 ${highlighted ? 'font-body-semibold text-lime' : 'font-body text-white'}`}>
                      {feature}
                    </Text>
                  </View>
                );
              })}
            </View>
            <View className="gap-sm">
              <PlanRow
                loading={subscriptions.catalogLoading}
                title="Annual"
                price={planCopy.annual.price}
                suffix={planCopy.annual.suffix}
                selected={selectedPlan === 'annual'}
                disabled={subscriptions.purchasing || subscriptions.restoring || subscriptions.managing}
                onPress={() => setSelectedPlan('annual')}
              />
              <PlanRow
                loading={subscriptions.catalogLoading}
                title="Monthly"
                price={planCopy.monthly.price}
                suffix={planCopy.monthly.suffix}
                selected={selectedPlan === 'monthly'}
                disabled={subscriptions.purchasing || subscriptions.restoring || subscriptions.managing}
                onPress={() => setSelectedPlan('monthly')}
              />
            </View>
            {!user ? (
              <ProAction label="Log in to continue" onPress={() => navigation.navigate('Login')} />
            ) : optionReady ? (
              <ProAction label={trialAvailable ? 'START MY 7-DAY FREE TRIAL' : 'Subscribe'}
                accessibilityLabel={trialAvailable ? 'Start my 7-day free trial' : 'Subscribe'}
                onPress={() => {

                  if (isOffline) showOfflineAction('subscriptions');
                  else void subscriptions.purchase(selectedPlan, 'button');
                }}
                loading={subscriptions.purchasing}
                loadingLabel="Processing…"
                disabled={checking || Boolean(subscriptions.statusError) || subscriptions.managing || subscriptions.restoring || subscriptions.status?.canPurchase !== true} />
            ) : null}
            {showCatalogRecovery ? (
              <View className="rounded-[20px] bg-surface p-md gap-sm">
                <Text
                  accessibilityLiveRegion="polite"
                  className="font-body text-subtle text-[14px] leading-[21px] text-center"
                >
                  {subscriptions.catalogError
                    ? 'Subscription options are temporarily unavailable.'
                    : selectedProduct?.trialEligibility === 'unknown'
                      ? 'We could not confirm your subscription offer.'
                      : 'This subscription option is currently unavailable.'}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Reload subscription options"
                  onPress={() => {
                    if (isOffline) showOfflineAction('subscriptions');
                    else void subscriptions.retry();
                  }}
                  className="min-h-[48px] items-center justify-center active:opacity-70"
                >
                  <Text className="font-heading-bold text-lime text-[14px] tracking-[1.5px] uppercase">
                    Reload subscription options
                  </Text>
                </Pressable>
              </View>
            ) : null}
            {user && optionReady && trialTerms ? (
              <Text className="font-body text-subtle text-[14px] leading-[20px] text-center">
                {`Payment details are required to start your free trial. Your trial ends on ${trialTerms.trialEndsOn}. Unless you cancel before it ends, your first payment of ${trialTerms.price} will be taken on ${trialTerms.firstPaymentOn}, then ${trialTerms.price} every ${trialTerms.period} until you cancel.`}
              </Text>
            ) : user && optionReady && selectedProduct ? (
              <Text className="font-body text-subtle text-[14px] leading-[20px] text-center">
                {`${selectedProduct.displayPrice} today, then ${selectedProduct.displayPrice} each ${selectedPlan === 'annual' ? 'year' : 'month'} until you cancel.`}
              </Text>
            ) : null}
            {canDismiss ? <Pressable
              onPress={() => { if (navigation.canGoBack()) navigation.goBack(); }}
              accessibilityRole="button"
              className="min-h-[48px] items-center justify-center active:opacity-70"
            >
              <Text className="font-heading-bold text-subtle text-[14px] tracking-[1.5px] uppercase">Not now</Text>
            </Pressable> : null}
            <Text className="font-body text-subtle text-[14px] leading-[20px] text-center">
              Crisis support is always free.
            </Text>
            {user && !subscriptions.storeSupported && !subscriptions.loading ? (
              <Text className="font-body text-subtle text-[13px] leading-[18px] text-center">Subscriptions aren’t available on this device right now.</Text>
            ) : null}
          </>
        ) : (
          <ProHeader
            title="Dad Health membership"
            description={isOffline
              ? 'Your membership will update when you reconnect.'
              : 'Your membership is temporarily unavailable.'}
          />
        )}

        {!showInitialSkeleton && !ui.active && canManage ? (
          <ProAction outlined label="Manage existing subscription" loading={subscriptions.managing}
            disabled={checking || ui.busy} onPress={() => void subscriptions.manage()} />
        ) : null}
        {(subscriptions.statusError || subscriptions.membershipError
          || (membershipRecovery && ui.active && subscriptions.actionError)) && !isOffline ? (
          <ProAction label="Try again"
            disabled={checking || subscriptions.purchasing || subscriptions.restoring || subscriptions.managing}
            onPress={() => void subscriptions.retry()} />
        ) : null}
        {feedbackAllowed && (displayError || subscriptions.notice) ? (
          <MessageModal title="Membership" message={displayError || subscriptions.notice} onDismissed={subscriptions.dismissNotice} />
        ) : null}

        {membershipRecovery || linked || (user && ui.active) ? (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Account settings"
            className="min-h-[44px] self-center justify-center"
            onPress={() => navigation.navigate(membershipRecovery ? 'RecoverySettings' : 'Settings')}
          >
            <Text className="font-body-semibold text-subtle underline">
              Account settings
            </Text>
          </Pressable>
        ) : null}
        <View className="flex-row flex-wrap items-center justify-center gap-sm">

          {user && subscriptions.storeSupported && !ui.verifiedMember && !recovery ? (
          <Pressable
            onPress={() => isOffline ? showOfflineAction('subscriptions') : void subscriptions.restore()}
            disabled={subscriptions.restoring || subscriptions.purchasing || subscriptions.managing}
            accessibilityRole="button"
            className="min-h-[44px] justify-center active:opacity-70"
          >
            <Text className="font-body-semibold text-subtle text-[13px]">
              {subscriptions.restoring ? 'Restoring…' : 'Restore purchases'}
            </Text>
          </Pressable>
        ) : null}


        </View>
        {renderMembershipSupport({
          setup: false,
          busy: ui.busy,
          onDirectory: user && directory.allowed === true
            ? () => navigation.navigate('TherapistDirectory')
            : undefined,
          onSupport: () => setSupportOpen(true),
        })}
        <View className="flex-row flex-wrap items-center justify-center gap-sm">
          {linked || blocked || recovery || subscriptions.statusError || (ui.active && !canManage && !manualAccess) ? (
            <Pressable accessibilityRole="link" className="min-h-[44px] justify-center"
              onPress={() => void Linking.openURL(`${webUrl}/support`).catch(() => Alert.alert('Contact support', 'hello@dadhealth.co.uk'))}>
              <Text className="font-body-semibold text-subtle text-[13px]">Contact support</Text>
            </Pressable>
          ) : null}
          {['Terms', 'Privacy'].map((label) => (
            <Pressable key={label} onPress={() => navigation.navigate(membershipRecovery ? 'RecoveryTerms' : 'TermsPrivacy')} accessibilityRole="link" className="min-h-[44px] justify-center px-xs">
              <Text className="font-body-semibold text-subtle text-[13px]">{label}</Text>
            </Pressable>
          ))}
        </View>
        {showPlanOptions && subscriptions.status?.isPro === false ? (
          <Text className="font-body text-subtle text-[13px] leading-[19px] text-center">
            {trialAvailable ? '7-day free trial for eligible new subscribers. Cancel anytime. ' : ''}
            Subscription renews automatically unless cancelled. You can manage or cancel it in your {Platform.OS === 'ios' ? 'App Store' : 'Google Play'} account.
          </Text>
        ) : null}
      </ScrollView>
      {supportOpen ? <CrisisSupportSheet onClose={() => setSupportOpen(false)} /> : null}
      {subscriptions.billingPrompt && !subscriptions.restoreConfirmed && focused && !supportOpen ? (
        <MembershipRestoredModal
          supportUrl={webUrl + '/support'}
          onDismissed={subscriptions.dismissBillingPrompt}
        />
      ) : null}
      {subscriptions.restoreConfirmed && focused && !supportOpen ? (
        <MembershipRestoredModal onDismissed={() => {
          if (subscriptions.dismissRestore() && canDismiss && navigation.canGoBack()) navigation.goBack();
        }} />
      ) : null}
    </SafeAreaView>
  );
}

/**
 * Initial membership and catalogue loading use a single matching layout.
 * Navigation and essential support links remain available outside this skeleton.
 */
function SubscriptionSkeleton({ featureCount }: { featureCount: number }) {
  return (
    <View accessible accessibilityLabel="Loading your subscription" accessibilityState={{ busy: true }} accessibilityLiveRegion="polite" className="gap-[16px]">
      <View className="items-center gap-sm pb-sm">
        <SkeletonBlock width={64} height={64} radius={32} />
        <SkeletonBlock width={180} height={14} radius={6} />
        <SkeletonBlock width={220} height={38} radius={8} />
        <SkeletonBlock width="85%" height={16} radius={6} />
        <SkeletonBlock width="65%" height={16} radius={6} />
      </View>
      <View style={{ borderCurve: 'continuous', padding: 12, gap: 4 }} className="rounded-[24px] bg-surface">
        {Array.from({ length: featureCount }, (_, index) => (
          <View key={index} style={{ paddingHorizontal: 12, paddingVertical: 12, gap: 12 }} className="flex-row items-start">
            <SkeletonBlock width={24} height={24} radius={12} />
            <View className="flex-1 gap-xs">
              <SkeletonBlock width="95%" height={15} radius={6} />
              <SkeletonBlock width="70%" height={15} radius={6} />
            </View>
          </View>
        ))}
      </View>
      <View className="gap-sm">
        {[0, 1].map(index => (
          <View key={index} style={{ borderCurve: 'continuous' }} className="min-h-[80px] rounded-[24px] bg-surface flex-row items-center gap-md px-[20px] py-md">
            <View className="flex-1 gap-xs">
              <SkeletonBlock width={100} height={27} radius={6} />
              <SkeletonBlock width="60%" height={15} radius={6} />
            </View>
            <SkeletonBlock width={24} height={24} radius={12} />
          </View>
        ))}
      </View>
      <SkeletonBlock height={52} radius={26} />
      <View className="items-center gap-sm">
        <SkeletonBlock width="80%" height={14} radius={6} />
        <SkeletonBlock width="60%" height={14} radius={6} />
      </View>
    </View>
  );
}

function ProHeader({ title, description, free = false }: { title: string; description: string; free?: boolean }) {
  return (
    <View className="items-center gap-sm pb-sm">
      <View className="h-[64px] w-[64px] rounded-full bg-olive-tint items-center justify-center mb-xs">
        <MaterialCommunityIcons name="crown" size={30} color={colors.lime} />
      </View>
      {free ? <Text className="font-heading-bold text-lime text-[13px] tracking-[2px]">DAD HEALTH MEMBERSHIP</Text> : null}
      <Text accessibilityRole="header" className={`font-heading text-white text-center uppercase ${free ? 'text-[38px] leading-[40px]' : 'text-[34px] leading-[37px]'}`}>{title}</Text>
      <Text className="font-body text-subtle text-[15px] leading-[22px] text-center max-w-[300px]">{description}</Text>
    </View>
  );
}

function ProAction({ label, accessibilityLabel, onPress, loadingLabel = 'Please wait…', loading = false, disabled = false, outlined = false }: {
  label: string; accessibilityLabel?: string; onPress(): void; loadingLabel?: string; loading?: boolean; disabled?: boolean; outlined?: boolean;
}) {
  return (
    <Pressable onPress={onPress} disabled={disabled || loading} accessibilityRole="button"
      accessibilityLabel={loading ? loadingLabel : accessibilityLabel ?? label} accessibilityState={{ disabled: disabled || loading, busy: loading }}
      className={`min-h-[52px] rounded-full px-lg flex-row items-center justify-center gap-sm active:opacity-80 ${outlined ? 'bg-surface-raised' : 'bg-lime'} ${disabled && !loading ? 'opacity-60' : ''}`}>
      <Text className={`text-center font-heading-bold text-[15px] tracking-[2px] uppercase ${outlined ? 'text-white' : 'text-dark'}`}>{loading ? loadingLabel : label}</Text>
      {loading ? <ButtonLoadingLine color={outlined ? colors.text : colors.dark} /> : null}
      {outlined ? <Feather name="external-link" size={17} color={colors.textSecondary} /> : null}
    </Pressable>
  );
}

function PlanRow({ title, price, suffix, selected, onPress, loading, disabled = false }: {
  loading: boolean;
  title: string;
  price: string | null;
  suffix: string;
  selected: boolean;
  onPress(): void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected, disabled }}
      style={{ borderCurve: 'continuous' }}
      className={`min-h-[80px] rounded-[24px] flex-row items-center gap-md border px-[20px] py-md active:opacity-80 ${selected ? 'border-lime bg-olive-tint' : 'border-transparent bg-surface'}`}>
      <View className="flex-1 gap-[2px]">
        <Text className={`font-heading text-[24px] leading-[27px] uppercase ${selected ? 'text-lime' : 'text-white'}`}>{title}</Text>
        {!price && loading ? <SkeletonBlock width={90} height={16} radius={6} /> : <Text className="font-body text-white text-[15px]">{price ? `${price} / ${suffix === 'per year' ? 'year' : 'month'}` : 'Price unavailable'}</Text>}
      </View>
      <View className={`h-[24px] w-[24px] rounded-full border-2 items-center justify-center ${selected ? 'border-lime' : 'border-faint'}`}>
        {selected ? <View className="h-[12px] w-[12px] rounded-full bg-lime" /> : null}
      </View>
    </Pressable>
  );
}

function providerName(provider: string | null): string | null {
  if (provider === 'apple') return 'Apple';
  if (provider === 'google') return 'Google Play';
  if (provider === 'stripe') return 'Dad Health website';
  if (provider === 'manual') return 'Dad Health';
  return null;
}

function MembershipRow({ label, value, icon }: { label: string; value: string; icon: React.ComponentProps<typeof Feather>['name'] }) {
  return (
    <View className="min-h-[32px] flex-row items-center gap-sm">
      <Feather name={icon} size={17} color={colors.lime} />
      <Text className="font-body text-subtle text-[14px]">{label}</Text>
      <Text selectable className="flex-1 text-right font-body-semibold text-white text-[15px]">{value}</Text>
    </View>
  );
}

function membershipPeriodLabel(value: string | null | undefined): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}T/.test(value)) return null;
  const date = new Date(value);
  const calendarDate = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || !Number.isFinite(calendarDate.getTime())
    || calendarDate.toISOString().slice(0, 10) !== value.slice(0, 10)) return null;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}
