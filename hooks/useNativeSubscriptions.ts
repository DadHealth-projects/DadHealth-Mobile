import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import type { ProductSubscription, Purchase } from 'react-native-iap';
import { useNetworkStatus } from '../contexts/NetworkContext';

import {
  getNativeIapModule,
  loadNativeSubscriptionStatus,
  getVerifiedSubscriptionSnapshot,
  rememberSubscriptionStatus,
  beginSubscriptionSnapshotRead,
  loadNativeMembership,
  type MembershipSubscription,
  resolveNativePlanEligibility,
  nativeSubscriptionUserMessage,
  NativeSubscriptionError,
  nativeProductIds,
  openSubscriptionManagement,
  prepareNativePurchase,
  purchaseErrorMessage,
  verifyNativePurchase,
  type NativePlanProduct,
  type NativeSubscriptionStatus,
  type SubscriptionPlan,
} from '../lib/nativeSubscriptions';

const CATALOG_READ_TIMEOUT_MS = 15_000;

async function readStoreCatalog<T>(read: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    return await Promise.race([
      Promise.resolve().then(read),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('Subscription catalogue timed out')),
          CATALOG_READ_TIMEOUT_MS,
        );
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

let diagnosticSequence = 0;
const diagnosticId = () => `iap-${Date.now().toString(36)}-${++diagnosticSequence}`;

// Bound the UI wait without cancelling receipt verification or retrying payment.
const STORE_READ_MS = 15000;
function boundedStoreWait<T>(work: Promise<T>, deadlineMs = STORE_READ_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Store confirmation timed out')), deadlineMs);
  });
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}

type Operation = { kind: 'purchase' | 'restore' | 'callback'; processing: boolean; diagnosticId: string };
type TransactionResult = { summary: NativeSubscriptionStatus; finishFailed: boolean };
type Transaction = { summary?: NativeSubscriptionStatus; finished: boolean; work?: Promise<TransactionResult> };

export function useNativeSubscriptions(userId: string | undefined, onEntitlementChanged?: () => void, purchaseRecovery?: { current: boolean }) {
  const [memberships, setMemberships] = useState<MembershipSubscription[] | null>(null);
  const [membershipLoading, setMembershipLoading] = useState(false);
  const [membershipError, setMembershipError] = useState<string | null>(null);
  const [returnState, setReturnState] = useState<'idle' | 'pending' | 'refreshed' | 'unknown'>('idle');
  const [managedId, setManagedId] = useState<string | null>(null);
  const [status, setStatus] = useState<NativeSubscriptionStatus | null>(() => getVerifiedSubscriptionSnapshot(userId));
  const [products, setProducts] = useState<NativePlanProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [purchasing, setPurchasing] = useState(false);
  const [purchaseCheckRequired, setPurchaseCheckRequired] = useState(Boolean(purchaseRecovery?.current));
  const markPurchaseRecovery = useCallback((required: boolean) => {
    if (!purchaseRecovery) return;
    purchaseRecovery.current = required;
    setPurchaseCheckRequired(required);
  }, [purchaseRecovery]);
  const [restoring, setRestoring] = useState(false);
  const [managing, setManaging] = useState(false);
  const [storeAvailable, setStoreAvailable] = useState(false);
  const [actionFailure, setActionFailure] = useState<{ message: string; code?: string } | null>(null);
  const error = actionFailure?.message ?? null;
  const setError = useCallback((message: string | null, code?: string) => {
    setActionFailure(message ? { message, code } : null);
  }, []);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusConfirmed, setStatusConfirmed] = useState(false);
  const { isOffline } = useNetworkStatus();
  const offline = useRef(isOffline);
  offline.current = isOffline;
  const [notice, setNotice] = useState<string | null>(null);
  const statusRequestId = useRef(0);
  const scope = useMemo(() => ({
    owner: userId, alive: false, lifecycle: 0, catalogId: 0, catalogReady: false,
    operation: null as Operation | null,
    purchaseAwaitingOutcome: false,
    management: null as object | null,
    loadFailed: false, membershipRequest: 0, returnGeneration: 0,
    handoff: null as { id: string; leftApp: boolean } | null,
    connection: null as Promise<unknown> | null,
    catalogWork: null as Promise<void> | null,
    transactions: new Map<string, Transaction>(),
    linkedReceipts: new Set<string>(),
    queued: new Map<string, Purchase>(),
  }), [userId]);
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const [stateScope, setStateScope] = useState(scope);
  const [restoreConfirmed, setRestoreConfirmed] = useState(false);
  const changed = useRef(onEntitlementChanged);
  changed.current = onEntitlementChanged;
  const isCurrent = useCallback(() => scope.alive && currentScope.current === scope, [scope]);

  const refreshStatus = useCallback(async () => {
    if (!scope.owner || !isCurrent()) return;
    const requestId = ++statusRequestId.current;
    const subscriptionGeneration = beginSubscriptionSnapshotRead();
    setStatusLoading(true);
    setStatusError(null);
    try {
      if (offline.current) throw new Error('offline');
      const owner = scope.owner;
      const read = loadNativeSubscriptionStatus(owner, false).catch(async (failure) => {
        if (purchaseRecovery || !(failure instanceof NativeSubscriptionError)
          || failure.code !== 'timeout'
          || !isCurrent()
          || offline.current
          || statusRequestId.current !== requestId) throw failure;

        await new Promise<void>(resolve => setTimeout(resolve, 1000));

        if (!isCurrent() || offline.current
          || statusRequestId.current !== requestId) throw failure;

        return loadNativeSubscriptionStatus(owner, false);
      });
      const next = await (purchaseRecovery ? boundedStoreWait(read) : read);
      if (!isCurrent() || statusRequestId.current !== requestId) return;
      rememberSubscriptionStatus(scope.owner, next, subscriptionGeneration);
      setStatus(next);
      if (next.isPro) markPurchaseRecovery(false);
      setActionFailure(previous => next.isPro || previous?.code === 'already_subscribed'
        || previous?.code === 'payment_pending' ? null : previous);
      setStatusConfirmed(true);
      scope.loadFailed = false;
      return next;
    } catch (statusError) {
      if (isCurrent() && statusRequestId.current === requestId) {
        scope.loadFailed = true;
        setStatusError(offline.current ? 'You are offline. Reconnect and try again.'
          : nativeSubscriptionUserMessage(statusError, 'We could not confirm your membership.'));
      }
      throw statusError;
    } finally {
      if (isCurrent() && statusRequestId.current === requestId) setStatusLoading(false);
    }
  }, [scope, isCurrent, purchaseRecovery, markPurchaseRecovery]);

  const refreshMembership = useCallback(async () => {
    if (!scope.owner || !isCurrent()) return false;
    const request = ++scope.membershipRequest;

    const lifecycle = scope.lifecycle;
    const valid = () => isCurrent() && lifecycle === scope.lifecycle && request === scope.membershipRequest;
    setMembershipLoading(true); setMembershipError(null);
    try {
      if (offline.current) throw new Error('offline');
      const next = await boundedStoreWait(loadNativeMembership(scope.owner));
      if (!valid()) return false;
      setMemberships(next);

      return true;
    } catch {

      if (valid()) setMembershipError('We could not confirm your membership details. Please try again.');
      return false;
    } finally { if (valid()) setMembershipLoading(false); }
  }, [scope, isCurrent]);

  const refreshAfterManagement = useCallback(async () => {
    const lifecycle = scope.lifecycle;
    if (!isCurrent()) return false;
    const generation = ++scope.returnGeneration;
    setReturnState('pending');
    const [statusOk, detailsOk] = await Promise.all([
      refreshStatus().then(result => Boolean(result), () => false), refreshMembership(),
    ]);
    if (!isCurrent() || scope.lifecycle !== lifecycle || generation !== scope.returnGeneration) return false;
    setReturnState(statusOk && detailsOk ? 'refreshed' : 'unknown');
    if (statusOk) changed.current?.();
    return statusOk && detailsOk;
  }, [scope, isCurrent, refreshStatus, refreshMembership]);

  const retryMembership = useCallback(() => scope.returnGeneration > 0 && !scope.handoff
    ? refreshAfterManagement() : refreshMembership(), [scope, refreshAfterManagement, refreshMembership]);

  const performCatalogRefresh = useCallback(async () => {
    if (!isCurrent()) return;
    const requestId = ++scope.catalogId;
    const valid = () => isCurrent() && requestId === scope.catalogId;
    const iap = getNativeIapModule();
    scope.catalogReady = false;
    setCatalogLoading(true);
    setCatalogError(null);
    let statusLoaded = false;
    try {
      const confirmedStatus = await refreshStatus();
      if (!valid() || !confirmedStatus) return;
      statusLoaded = true;

      // Existing Pro members do not need purchase options.
      if (confirmedStatus.isPro) {
        setProducts([]);
        setStoreAvailable(false);

        if (confirmedStatus.primaryProvider === 'apple') {
          await refreshMembership();
        }

        return;
      }
      if (!iap || (Platform.OS !== 'ios' && Platform.OS !== 'android')) {
        if (valid()) setStoreAvailable(false);
        return;
      }
      scope.connection ??= iap.initConnection();
      const connection = scope.connection;

      try {
        const connected = await readStoreCatalog(() => connection);
        if (connected === false) {
          throw new Error('Store connection unavailable');
        }
      } catch (failure) {
        if (valid() && scope.connection === connection) {
          scope.connection = null;
        }
        throw failure;
      }
      if (!valid()) return;
      const ids = nativeProductIds();
      if (!ids.length) throw new Error('Catalog configuration unavailable');
      const fetched = await readStoreCatalog(
        () => iap.fetchProducts({ skus: ids, type: 'subs' }),
      );
      if (!valid()) return;
      const mapped = await readStoreCatalog(() =>
        resolveNativePlanEligibility((fetched ?? []) as ProductSubscription[],
          (groupId) => iap.isEligibleForIntroOfferIOS(groupId)),
      );
      if (!valid()) return;
      if (!mapped.length) {
        throw new Error('No subscription options returned');
      }
      setProducts(mapped);
      scope.catalogReady = true;
      setStoreAvailable(true);
    } catch {
      if (valid()) {
        setStoreAvailable(false);
        if (statusLoaded) {
          scope.loadFailed = true;
          setCatalogError('We could not load subscription options. Please try again.');
        }
      }
    } finally {
      if (valid()) setCatalogLoading(false);
    }
  }, [scope, isCurrent, refreshStatus, refreshMembership]);

  const refreshCatalog = useCallback((): Promise<void> => {
    if (!isCurrent()) return Promise.resolve();
    if (scope.catalogWork) return scope.catalogWork;

    const work = performCatalogRefresh().finally(() => {
      if (scope.catalogWork === work) {
        scope.catalogWork = null;
      }
    });

    scope.catalogWork = work;
    return work;
  }, [scope, isCurrent, performCatalogRefresh]);

  const publishSummary = useCallback((summary: NativeSubscriptionStatus) => {
    if (!isCurrent()) return;
    statusRequestId.current += 1;
    if (scope.owner) rememberSubscriptionStatus(scope.owner, summary);
    setStatus(summary);
    setStatusConfirmed(true);
    setStatusLoading(false);
    setStatusError(null);
    changed.current?.();
  }, [isCurrent, scope]);

  // Share verification/finishing between listener callbacks and explicit restore.
  // Keep verified results when finishing fails so a retry cannot claim verification failed.
  const settleTransaction = useCallback(async (purchase: Purchase): Promise<TransactionResult> => {
    const iap = getNativeIapModule();
    if (!scope.owner || !isCurrent() || !iap) throw new Error('Account changed');
    const lifecycle = scope.lifecycle;
    if (!purchase.id || !purchase.purchaseToken || !nativeProductIds().includes(purchase.productId)) {
      throw new Error('Incomplete store purchase');
    }
    const key = `${purchase.productId}:${purchase.id}`;
    let entry = scope.transactions.get(key);
    if (!entry) {
      entry = { finished: false };
      scope.transactions.set(key, entry);
    }
    if (entry.work) return entry.work;
    const transaction = entry;
    const operationId = scope.operation?.diagnosticId ?? diagnosticId();
    transaction.work = (async () => {

      const summary = transaction.summary
        ? await loadNativeSubscriptionStatus(scope.owner!)
        : await verifyNativePurchase(purchase, scope.owner!, operationId);

      if (!isCurrent() || lifecycle !== scope.lifecycle) throw new Error('Account changed');
      transaction.summary = summary;
      publishSummary(summary);
      if (summary.isPro) {
        markPurchaseRecovery(false);
        setNotice(null);
        setError(null);
      }

      if (summary.isPro && summary.primaryProvider === 'apple') {
        void refreshMembership();
      }

      // Play acknowledgement belongs to the verified server save. On Android
      // finishTransaction would send the same acknowledgement a second time.
      if (Platform.OS === 'android') transaction.finished = true;
      if (!transaction.finished) {
        try {

          const finish = iap.finishTransaction({ purchase, isConsumable: false });
          await (purchaseRecovery ? boundedStoreWait(finish) : finish);
          transaction.finished = true;

        } catch {

          return { summary, finishFailed: true };
        }
      }
      return { summary, finishFailed: false };
    })();
    try { return await transaction.work; }
    catch (error) {

      throw error;
    }
    finally { transaction.work = undefined; }
  }, [scope, isCurrent, publishSummary, refreshMembership, purchaseRecovery, markPurchaseRecovery, setError]);

  const processPurchase = useCallback(async (purchase: Purchase): Promise<void> => {
    if (!isCurrent() || !scope.owner || !nativeProductIds().includes(purchase.productId)) return;
    const key = `${purchase.productId}:${purchase.id}`;
    // Only suppress replays for this owner. Explicit restore always re-verifies.
    if (!scope.operation && scope.linkedReceipts.has(key)) return;
    if (scope.transactions.get(key)?.work || scope.transactions.get(key)?.finished) return;
    if (scope.operation?.kind === 'restore' || scope.operation?.processing) {
      scope.queued.set(purchase.id, purchase);
      return;
    }
    if (purchase.purchaseState === 'pending') {
      scope.purchaseAwaitingOutcome = false;
      scope.operation = null;
      setPurchasing(false);
      setError(null);
      markPurchaseRecovery(true);
      setNotice('Your purchase is pending approval from the store.');
      return;
    }
    if (purchase.purchaseState !== 'purchased') return;
    scope.purchaseAwaitingOutcome = false;
    markPurchaseRecovery(true);
    const operation = scope.operation ?? { kind: 'callback' as const, processing: false, diagnosticId: diagnosticId() };

    scope.operation = operation;
    operation.processing = true;
    setPurchasing(true);
    setError(null);
    setNotice(null);
    try {
      const verification = settleTransaction(purchase);
      // Release only the UI wait. The transaction stays shared and can still publish verified access.
      const result = await (purchaseRecovery ? boundedStoreWait(verification, 45000) : verification);
      if (!isCurrent() || scope.operation !== operation) return;
      const provider = Platform.OS === 'ios' ? 'apple' : 'google';
      const confirmed = result.summary.isPro && result.summary.activeProviders.includes(provider);
      setNotice(confirmed ? 'Your membership is now active.'
        : 'Your purchase was checked, but no active store subscription was confirmed.');
      if (result.finishFailed) setError('Your purchase was verified, but store completion failed. Please retry using Restore purchases.');
    } catch (purchaseError) {
      if (isCurrent() && scope.operation === operation) {
        const code = purchaseError instanceof NativeSubscriptionError ? purchaseError.code : undefined;
        if (code === 'already_linked') scope.linkedReceipts.add(key);
        setError(nativeSubscriptionUserMessage(purchaseError, "We couldn't verify your purchase. Please try again."), code);
      }
    } finally {
      if (isCurrent() && scope.operation === operation) {

        scope.operation = null;
        setPurchasing(false);
        while (isCurrent() && !scope.operation && scope.queued.size) {
          const next = scope.queued.entries().next().value!;
          scope.queued.delete(next[0]);
          await processPurchase(next[1]);
        }
      }
    }
  }, [scope, isCurrent, settleTransaction, markPurchaseRecovery, purchaseRecovery]);

  const [billingResult, setBillingResult] = useState<object | null>(null);
  const retry = useCallback(async (mode?: 'membership') => {
    if (!isCurrent() || scope.operation || scope.management) return;
    if (mode === 'membership') {
      setNotice(null);

      const next = await refreshStatus().catch(() => undefined);

      if (!next || !isCurrent() || scope.operation || scope.management) return;

      if (next.isPro) return;

      if (!next.canPurchase) {
        setBillingResult(next);
        return;
      }
    }

    await refreshCatalog();
  }, [scope, isCurrent, refreshCatalog, refreshStatus]);

  useEffect(() => {
    scope.alive = true;
    const lifecycle = ++scope.lifecycle;
    scope.operation = null;
    scope.purchaseAwaitingOutcome = false;
    scope.management = null;
    setManaging(false);
    scope.transactions.clear();
    scope.queued.clear();
    scope.connection = null;
    setStateScope(scope);
    setMemberships(null); setMembershipLoading(false); setMembershipError(null); setReturnState('idle'); setManagedId(null); scope.handoff = null;
    setStatus(getVerifiedSubscriptionSnapshot(scope.owner));
    setStatusConfirmed(false);
    setProducts([]);
    setError(null);
    setStatusError(null);
    setCatalogError(null);
    setStatusLoading(false);
    setNotice(null);
    setPurchasing(false);
    setPurchaseCheckRequired(Boolean(purchaseRecovery?.current));
    setRestoring(false);
    setRestoreConfirmed(false);
    setManaging(false);
    setStoreAvailable(false);
    setLoading(true);
    const iap = getNativeIapModule();
    const updateSubscription = iap?.purchaseUpdatedListener((purchase) => {
      if (!isCurrent() || scope.lifecycle !== lifecycle) return;

      // An unsolicited callback is a recovered transaction, not a new
      // purchase initiated by tapping Subscribe.

      void processPurchase(purchase);
    });
    const errorSubscription = iap?.purchaseErrorListener((purchaseError) => {

      if (!isCurrent() || scope.lifecycle !== lifecycle || !scope.purchaseAwaitingOutcome
        || (scope.operation && (scope.operation.kind !== 'purchase' || scope.operation.processing))) return;
      scope.purchaseAwaitingOutcome = false;
      scope.operation = null;
      setPurchasing(false);
      if (Platform.OS === 'android' && purchaseError && typeof purchaseError === 'object') {
        const { code, responseCode } = purchaseError as { code?: string; responseCode?: number };
        if (typeof __DEV__ !== 'undefined' && __DEV__) console.info('[Play checkout]', code, responseCode);
        if ((code === 'item-unavailable' || code === 'E_ITEM_UNAVAILABLE' || responseCode === 4)
          && !scope.queued.size && ![...scope.transactions.values()].some(t => t.work)) {
          markPurchaseRecovery(false);
          setError(null);
          setNotice('Google Play could not find this plan. Check your Play Store account and try again.');
          return;
        }
      }
      const message = purchaseErrorMessage(purchaseError);
      if (!message) markPurchaseRecovery(false);
      setError(message);
      setNotice(message ? null : 'Purchase cancelled.');
    });
    void refreshCatalog()
      .finally(() => { if (isCurrent() && scope.lifecycle === lifecycle) setLoading(false); });
    return () => {
      scope.alive = false;
      scope.catalogWork = null;
      scope.catalogId += 1;
      statusRequestId.current += 1;
      updateSubscription?.remove();
      errorSubscription?.remove();
      if (iap) void iap.endConnection().catch(() => undefined);
    };
  }, [processPurchase, refreshStatus]);


  useEffect(() => {
    let previousState = AppState.currentState;
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active' && scope.handoff) scope.handoff.leftApp = true;
      if (nextState === 'active' && previousState !== 'active' && scope.handoff?.leftApp) {
        scope.handoff = null;
        void refreshAfterManagement();
      } else if (nextState === 'active' && previousState !== 'active' && scope.owner
        && !scope.operation && !scope.management
        && !offline.current) void retry();
      previousState = nextState;
    });
    return () => subscription.remove();
  }, [scope, retry, refreshAfterManagement]);

  const wasOffline = useRef(isOffline);

  useEffect(() => {
    const reconnected = wasOffline.current && !isOffline;
    wasOffline.current = isOffline;
    if (reconnected && scope.owner && isCurrent()
      && !scope.operation && !scope.management) {
      void retry();
    }
  }, [isOffline, scope, isCurrent, retry]);

  const purchase = useCallback(async (plan: SubscriptionPlan, source: 'button' | 'unknown' = 'unknown') => {

    if (!isCurrent() || scope.operation || scope.management || purchaseRecovery?.current) return;
    const iap = getNativeIapModule();
    const product = products.find((item) => item.plan === plan);
    if (!scope.owner || !iap || !scope.catalogReady || !storeAvailable || !product
      || product.trialEligibility === 'unknown' || !product.displayPrice.trim()
      || statusLoading || statusError || status?.canPurchase !== true) {
      setError('We could not confirm this subscription option. Please try again.');
      return;
    }
    const operation: Operation = { kind: 'purchase', processing: false, diagnosticId: diagnosticId() };

    scope.operation = operation;
    scope.purchaseAwaitingOutcome = true;
    setPurchasing(true);
    setError(null);
    setNotice(null);
    try {

      const prepare = prepareNativePurchase(plan, scope.owner);
      const preparation = await (purchaseRecovery ? boundedStoreWait(prepare) : prepare);

      if (!isCurrent() || scope.operation !== operation) return;
      if (preparation.productId !== product.productId) throw new Error('This subscription is not available right now.');
      let returned: unknown;
      if (preparation.provider === 'apple') {

        markPurchaseRecovery(true);
        const request = iap.requestPurchase({
          type: 'subs',
          request: { apple: { sku: product.productId, appAccountToken: preparation.appAccountToken } },
        });
        returned = await (purchaseRecovery ? boundedStoreWait(request, 45000) : request);

      } else {
        const rows = await readStoreCatalog(() =>
          iap.fetchProducts({ skus: [product.productId], type: 'subs' }));
        if (!isCurrent() || scope.operation !== operation || operation.processing) return;
        const options = await resolveNativePlanEligibility(
          (rows ?? []) as ProductSubscription[], group => iap.isEligibleForIntroOfferIOS(group));
        if (!isCurrent() || scope.operation !== operation || operation.processing) return;
        const fresh = options.find(p => p.plan === plan && p.productId === product.productId);
        if (typeof __DEV__ !== 'undefined' && __DEV__) console.info('[Play refresh]', plan,
          fresh?.basePlanId, fresh?.trialOfferId ?? 'base', fresh?.displayPrice,
          fresh?.offerToken === product.offerToken ? 'same' : 'changed');
        if (!fresh?.offerToken || fresh.basePlanId !== product.basePlanId ||
            fresh.displayPrice !== product.displayPrice || fresh.trialOfferId !== product.trialOfferId ||
            fresh.trialEligibility !== product.trialEligibility || fresh.hasSevenDayTrial !== product.hasSevenDayTrial) {
          scope.operation = null;
          scope.purchaseAwaitingOutcome = false;
          setPurchasing(false);
          setProducts(options);
          setNotice('Google Play updated the available plans. Review them before subscribing.');
          return;
        }
        if (product.basePlanId !== preparation.basePlanId || !product.offerToken
          || (product.hasSevenDayTrial && (!product.trialOfferId || product.trialOfferId !== preparation.trialOfferId))) {
          throw new Error('This subscription offer is not available right now.');
        }
        markPurchaseRecovery(true);
        const request = iap.requestPurchase({
          type: 'subs',
          request: { google: {
            skus: [product.productId],
            subscriptionOffers: [{ sku: product.productId, offerToken: fresh.offerToken }],
            obfuscatedAccountId: preparation.obfuscatedAccountId,
          } },
        });
        returned = await (purchaseRecovery ? boundedStoreWait(request, 45000) : request);
      }
      // A returned receipt is useful even when the native listener is delayed.
      // If it is absent, inspect the store once, then the canonical server status.
      if (purchaseRecovery && isCurrent() && scope.operation === operation && !operation.processing) {
        const valid = () => isCurrent() && scope.operation === operation && !operation.processing;
        const matches = (value: unknown): value is Purchase => {
          if (!value || typeof value !== 'object') return false;
          const item = value as Partial<Purchase>;
          return item.productId === product.productId && typeof item.id === 'string' &&
            (item.purchaseState === 'pending' || (item.purchaseState === 'purchased' && Boolean(item.purchaseToken)));
        };
        let candidate = (Array.isArray(returned) ? returned : [returned]).find(matches);
        if (!candidate) {
          const available = await boundedStoreWait(iap.getAvailablePurchases({
            onlyIncludeActiveItemsIOS: true, includeSuspendedAndroid: false,
          }));
          if (!valid()) return;
          candidate = available.find(matches);
        }
        if (!valid()) return;
        if (candidate) {
          await processPurchase(candidate);
        } else {
          const latest = await refreshStatus();
          if (!valid()) return;
          scope.operation = null;
          scope.purchaseAwaitingOutcome = !latest?.isPro;
          setPurchasing(false);
          if (latest?.isPro) markPurchaseRecovery(false);
          else setError('The store has not confirmed this purchase yet. Check your purchase before subscribing again.');
        }
      }
    } catch (purchaseError) {

      if (!isCurrent() || scope.operation !== operation || operation.processing) return;

      scope.purchaseAwaitingOutcome = false;
      scope.operation = null;
      setPurchasing(false);
      if (Platform.OS === 'android' && purchaseError && typeof purchaseError === 'object') {
        const { code, responseCode } = purchaseError as { code?: string; responseCode?: number };
        if (typeof __DEV__ !== 'undefined' && __DEV__) console.info('[Play checkout]', code, responseCode);
        if ((code === 'item-unavailable' || code === 'E_ITEM_UNAVAILABLE' || responseCode === 4)
          && !scope.queued.size && ![...scope.transactions.values()].some(t => t.work)) {
          markPurchaseRecovery(false);
          setError(null);
          setNotice('Google Play could not find this plan. Check your Play Store account and try again.');
          return;
        }
      }
      const message = purchaseErrorMessage(purchaseError);
      if (!message) markPurchaseRecovery(false);
      else if (purchaseRecovery?.current) scope.purchaseAwaitingOutcome = true;
      setError(purchaseRecovery?.current ? 'We could not confirm your purchase. Check your purchase before subscribing again.' : message ? nativeSubscriptionUserMessage(purchaseError, message) : null,
        purchaseError instanceof NativeSubscriptionError ? purchaseError.code : undefined);
      setNotice(message ? null : 'Purchase cancelled.');
    } finally {
      // requestPurchase may return before the purchase listener receives
      // the transaction. Do not treat that as failed confirmation.
    }
  }, [scope, isCurrent, products, storeAvailable, status, statusLoading, statusError, purchaseRecovery, markPurchaseRecovery, processPurchase, refreshStatus]);

  const restore = useCallback(async (showConfirmation = true) => {
    if (!isCurrent() || restoreConfirmed || scope.operation || scope.management || !scope.owner) return;
    const iap = getNativeIapModule();
    if (!iap) {
      setError('Purchases can only be restored from the Dad Health app installed through the store.');
      return;
    }
    const operation: Operation = { kind: 'restore', processing: true, diagnosticId: diagnosticId() };

    scope.operation = operation;
    scope.purchaseAwaitingOutcome = false;
    const valid = () => isCurrent() && scope.operation === operation;
    let ownershipConflict = false;
    const reportConflict = () => {
      markPurchaseRecovery(true);
      setError(nativeSubscriptionUserMessage(
        new NativeSubscriptionError('Subscription already linked', 'already_linked'),
        'Please log in to the original Dad Health account.'
      ), 'already_linked');
    };
    setRestoring(true);
    setError(null);
    setNotice(null);
    try {
      if (offline.current) {
        throw new Error('offline');
      }

      scope.connection ??= iap.initConnection().catch(failure => {
        scope.connection = null;
        throw failure;
      });

      await (purchaseRecovery ? boundedStoreWait(scope.connection) : scope.connection);
      if (!valid()) return;

      const readAvailable = iap.getAvailablePurchases({
        onlyIncludeActiveItemsIOS: true,
        includeSuspendedAndroid: false,
      });
      const available = await (purchaseRecovery ? boundedStoreWait(readAvailable) : readAvailable);
      if (!valid()) return;
      const configured = new Set(nativeProductIds());
      const purchases = available.filter((item) => configured.has(item.productId));
      const pendingApproval = Platform.OS === 'android' && purchases.some(item => item.purchaseState === 'pending');
      let verified = 0;
      let failed = 0;
      let finishFailed = false;
      for (const restored of purchases) {
        if (!valid()) return;
        if (Platform.OS === 'android' && restored.purchaseState !== 'purchased') continue;
        try {
          const verification = settleTransaction(restored);
          const result = await (purchaseRecovery ? boundedStoreWait(verification, 45000) : verification);
          verified += 1;
          finishFailed ||= result.finishFailed;
        } catch (failure) {
          failed += 1;
          if (failure instanceof NativeSubscriptionError && failure.code === 'already_linked') {
            ownershipConflict = true;
            scope.linkedReceipts.add(restored.productId + ':' + restored.id);
          }
        }
        scope.queued.delete(restored.id);
      }
      if (!valid()) return;
      const latest = await refreshStatus();
      if (!valid() || !latest) return;
      const provider = Platform.OS === 'ios' ? 'apple' : 'google';
      const restoredAccess = verified > 0 && latest.isPro && latest.activeProviders.includes(provider);
      // A native restore may be empty while an earlier verification is still running.
      const verifying = [...scope.transactions.values()].some(transaction => transaction.work);
      if (latest.isPro || (!purchases.length && latest.canPurchase && !scope.queued.size && !verifying)) {
        markPurchaseRecovery(false);
      }

      setNotice(null);
      if (ownershipConflict && !restoredAccess) {
        reportConflict();
      } else if (failed) {
        setError(restoredAccess
          ? 'Your membership is confirmed, but restore is incomplete. Retry Restore purchases for the remaining items.'
          : 'Some purchases could not be restored. Please try again with the Dad Health account used to subscribe.');
      } else if (finishFailed) {
        setError(restoredAccess
          ? 'Your membership is confirmed, but store completion needs attention. Retry Restore purchases.'
          : 'Your purchases were checked, but no active store subscription was confirmed and store completion needs attention. Retry Restore purchases.');
      } else if (pendingApproval && !restoredAccess) {
        markPurchaseRecovery(true);
        setError(null);
        setNotice('Your purchase is pending approval from the store.');
      } else {
        setError(null);
        if (restoredAccess) {
          if (showConfirmation && !verifying && !purchases.some(item => item.purchaseState === 'pending')) {
            setRestoreConfirmed(true);
          }
        } else {
          setNotice(verifying && !latest.isPro ? 'Your purchase is still being verified.'
            : 'No active Dad Health subscription was found for this store account.');
        }
      }
      changed.current?.();
    } catch {
      if (valid()) {
        setNotice(null);
        if (ownershipConflict) reportConflict();
        else setError('We could not complete restore. Any confirmed access is unchanged. Please try again.');

      }
    } finally {
      if (isCurrent() && scope.operation === operation) {
        scope.operation = null;
        setRestoring(false);
        const queued = [...scope.queued.values()];
        scope.queued.clear();
        for (const purchase of queued) await processPurchase(purchase);
      }
    }
  }, [scope, isCurrent, settleTransaction, refreshStatus, processPurchase, purchaseRecovery, markPurchaseRecovery, restoreConfirmed]);

  const manage = useCallback(async (subscriptionId?: string): Promise<boolean> => {
    if (!isCurrent() || !scope.owner || scope.management || scope.operation || offline.current) return false;
    const operation = {};
    const lifecycle = scope.lifecycle;
    scope.management = operation;
    const valid = () => isCurrent() && scope.lifecycle === lifecycle && scope.management === operation;
    setManaging(true);
    setError(null);
    try {
      if (subscriptionId) { scope.returnGeneration++; scope.handoff = { id: subscriptionId, leftApp: false }; setManagedId(subscriptionId); setReturnState('pending'); }
      const handoff = await boundedStoreWait(openSubscriptionManagement(scope.owner, valid, subscriptionId), 45000);
      if (!valid() || !handoff) return false;

      if (handoff === 'native') {
        scope.handoff = null;
        await refreshAfterManagement();
      }

      return valid();
    } catch (manageError) {
      if (valid()) { scope.handoff = null; setReturnState('unknown'); setError(nativeSubscriptionUserMessage(manageError, 'We could not open subscription management.'),
        manageError instanceof NativeSubscriptionError ? manageError.code : undefined); }
      return false;
    } finally {
      if (scope.management === operation) {
        if (valid()) setManaging(false);
        scope.management = null;
      }
    }
  }, [scope, isCurrent, refreshAfterManagement]);

  const sameAccount = stateScope === scope;
  return {
    billingPrompt: sameAccount && billingResult !== null && billingResult === status,
    dismissBillingPrompt: () => setBillingResult(null),
    status: sameAccount ? status : null,
    products: sameAccount ? products : [],
    loading: !sameAccount || loading,
    catalogLoading: !sameAccount || catalogLoading,
    purchasing: sameAccount && purchasing,
    purchaseCheckRequired: sameAccount && purchaseCheckRequired,
    restoring: sameAccount && restoring,
    restoreConfirmed: sameAccount && restoreConfirmed,
    dismissRestore: () => {
      if (!isCurrent() || !restoreConfirmed) return false;
      setRestoreConfirmed(false);
      return true;
    },
    managing: sameAccount && managing,
    storeAvailable: sameAccount && storeAvailable,
    storeSupported: Boolean(getNativeIapModule()),
    error: sameAccount ? error ?? statusError ?? catalogError : null,
    actionError: sameAccount ? error : null,
    actionErrorCode: sameAccount ? actionFailure?.code ?? null : null,
    statusError: sameAccount ? statusError : null,
    catalogError: sameAccount ? catalogError : null,
    statusLoading: !sameAccount || statusLoading,
    statusConfirmed: sameAccount && statusConfirmed,
    notice: sameAccount ? notice : null,
    dismissNotice: () => {
      if (isCurrent()) setNotice(current => current === notice ? null : current);
    },
    memberships: sameAccount ? memberships : null, membershipLoading: sameAccount && membershipLoading,
    membershipError: sameAccount ? membershipError : null, returnState: sameAccount ? returnState : 'idle',
    managedId: sameAccount ? managedId : null, refreshMembership, retryMembership,
    purchase, restore, manage, refreshStatus, retry,
  };
}
