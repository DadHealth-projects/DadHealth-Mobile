import type { useNativeSubscriptions } from '../hooks/useNativeSubscriptions';

// Presentation only. Neither a store callback nor a cached offer grants access.
export default function subscriptionUiState(
  subscriptions: ReturnType<typeof useNativeSubscriptions>,
  signedIn: boolean,
  offline: boolean,
  selected: ReturnType<typeof useNativeSubscriptions>['products'][number] | undefined,
) {
  const { status, actionErrorCode, purchaseCheckRequired, statusConfirmed, statusError } = subscriptions;
  const active = status?.isPro === true;
  const verified = signedIn && statusConfirmed && !statusError && !offline;
  const linked = signedIn && !active && actionErrorCode === 'already_linked';
  const recovery = signedIn && !active && !linked && purchaseCheckRequired;
  const blocked = !active && !linked && !recovery && signedIn && (
    status?.canPurchase === false || actionErrorCode === 'payment_pending' || actionErrorCode === 'already_subscribed'
  );
  const provider = status?.managementProvider;
  const canManage = verified && !linked && !recovery &&
    (provider === 'apple' || provider === 'google' || provider === 'stripe') &&
    (!active || provider === status.primaryProvider);
  const busy = subscriptions.purchasing || subscriptions.restoring || subscriptions.managing;
  const checking = subscriptions.loading || subscriptions.statusLoading || subscriptions.catalogLoading;
  const offer = signedIn && verified && !active && !linked && !blocked && !recovery && status?.canPurchase === true;
  const priced = offer && subscriptions.storeAvailable && Boolean(selected?.displayPrice.trim());
  const paid = priced && selected?.trialEligibility === 'ineligible';
  const trialEligible = priced && selected?.trialEligibility === 'eligible' && selected.hasSevenDayTrial;
  return { paid, trialEligible, active, linked, recovery, blocked, canManage, busy, checking, offer,
    verifiedMember: verified && active && !subscriptions.statusLoading,
    message: linked
      ? 'This subscription is connected to another Dad Health account. Sign in with the account you originally used to subscribe, then restore your purchases.'
      : recovery ? 'Check your purchase before subscribing again.'
      : 'Check your existing membership before subscribing again.' };
}
