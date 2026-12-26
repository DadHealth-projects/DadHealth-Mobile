import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { newPrivacyOperation, parsePrivacyStatus, privacyRequest, PrivacyRequestError, rememberPrivacyRecovery, type PrivacyKind, type PrivacyOperation, type PrivacyStatus } from '../lib/accountPrivacy';

function exportReceipt(saved: string | null, owner: string) {
  if (!saved) return null;
  try {
    const op = JSON.parse(saved) as PrivacyOperation;
    return op?.owner === owner && op.kind === 'export' && typeof op.id === 'string' && /^[a-f0-9-]{36}$/i.test(op.id) && typeof op.recovery === 'string'
      ? op : null;
  } catch { return null; }
}

export function useAccountPrivacy(owner: string | undefined, kind: PrivacyKind | null) {
  const current = useRef(''); current.current = `${owner}:${kind}`;
  const active = useRef<AbortController | null>(null);
  const writing = useRef(false);
  const reading = useRef<AbortController | null>(null);
  const hydrated = useRef(false);
  const [historyKey, setHistoryKey] = useState<string | null>(null);
  const exportPrepared = useRef(false);
  const trackedExport = useRef<string | null>(null);
  const operation = useRef<PrivacyOperation | null>(null);
  const [view, setView] = useState<{ key: string; status: PrivacyStatus | null; lastFailedExport?: PrivacyStatus | null; busy: boolean; error: string | null; destination: string | null; confirmation: string | null; subscriptionProviders?: string[] | null }>
    ({ key: '', status: null, busy: false, error: null, destination: null, confirmation: null });
  const key = `${owner}:${kind}`;
  const storageKey = `dadhealth.privacy.${owner}.${kind}`;
  // A receipt identifies a request. Only an authenticated response establishes its state.
  const recoverExport = useCallback(async (controller: AbortController) => {
    if (!owner || kind !== 'export') return;
    const result = await privacyRequest(owner, 'export', controller.signal);
    if (current.current !== key || controller.signal.aborted) return;
    if (result?.status === null) {
      // A missing history response is not proof an uncertain POST was never
      // accepted. Keep its receipt; only clear the historical failure note.
      setView(v => ({ ...v, error: null, lastFailedExport: null }));
      return;
    }
    const id = result?.status?.id;
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/i.test(id)) throw new PrivacyRequestError('invalid_response');
    const stored = operation.current ?? exportReceipt(await SecureStore.getItemAsync(storageKey), owner);
    if (current.current !== key || controller.signal.aborted) return;
    let receipt = stored;
    if (receipt?.id !== id) {
      const saved = await SecureStore.getItemAsync(`${storageKey}.previous`);
      if (current.current !== key || controller.signal.aborted) return;
      receipt = exportReceipt(saved, owner);
    }
    const recovered: PrivacyOperation = receipt?.id === id ? receipt : { id, owner, kind, recovery: '' };
    const status = parsePrivacyStatus(result.status, recovered);
    const activeExport = ['queued', 'processing', 'reconfirmation_required'].includes(status.state);
    const visible = activeExport || trackedExport.current === id;
    if (stored?.id !== id) await SecureStore.setItemAsync(storageKey, JSON.stringify(recovered));
    if (current.current !== key || controller.signal.aborted) return;
    trackedExport.current = visible ? id : null;
    operation.current = visible ? recovered : null;
    setView(v => ({ ...v, key, status: visible ? status : null, lastFailedExport: !visible && ['failed', 'delivery_failed'].includes(status.state) ? status : null, confirmation: null, error: null }));
    return visible ? status : null;
  }, [owner, kind, key, storageKey]);

  const readOperation = useCallback(async (op: PrivacyOperation, controller: AbortController) => {
    try {
      const result = await privacyRequest(op.owner, `operations/${op.id}`, controller.signal, undefined, op.kind === 'delete' ? op.recovery : undefined);
      return parsePrivacyStatus(result, op);
    } catch (error) {
      if (op.kind !== 'export' || !(error instanceof PrivacyRequestError) || error.reason !== 'operation_not_found') throw error;
      if (current.current === key && !controller.signal.aborted) return recoverExport(controller);
    }
  }, [key, recoverExport]);

  const refresh = useCallback(async (retry = false) => {
    if (exportPrepared.current || current.current !== key || writing.current || reading.current && !reading.current.signal.aborted) return;
    const op = operation.current;
    if (!op && kind !== 'export') return;
    active.current?.abort();
    const controller = new AbortController();
    active.current = reading.current = controller;
    try {
      if (retry && owner && kind === 'export' && !hydrated.current) {
        const saved = await SecureStore.getItemAsync(storageKey);
        if (current.current !== key || controller.signal.aborted) return;
        operation.current = exportReceipt(saved, owner);
        hydrated.current = true;
      }
      // On open, even a valid local receipt can predate another device's export.
      if (!op || (op.kind === 'export' && !trackedExport.current)) {
        await recoverExport(controller);
        return;
      }
      const status = await readOperation(op, controller);
      if (!status || current.current !== key || controller.signal.aborted) return;
      if (op.kind === 'delete') await rememberPrivacyRecovery(op, true, () => current.current === key && !controller.signal.aborted);
      if (current.current === key && !controller.signal.aborted) setView(v => ({ ...v, key, status, error: null }));
    } catch (error) {
      if (current.current === key && !controller.signal.aborted && !(error instanceof PrivacyRequestError && error.reason === 'operation_not_found'))
        setView(v => ({ ...v, key, error: 'We couldn’t confirm your request yet. It will be checked when you return.' }));
    }
    finally { if (reading.current === controller) reading.current = null; }
  }, [key, kind, owner, storageKey, recoverExport, readOperation]);
  useEffect(() => {
    trackedExport.current = null;
    setHistoryKey(null);
    writing.current = false; hydrated.current = false; exportPrepared.current = false; operation.current = null; active.current?.abort();
    setView({ key, status: null, busy: false, error: null, destination: null, confirmation: null });
    if (!owner || !kind) return;
    let alive = true;
    void SecureStore.getItemAsync(storageKey).then(async saved => {
      if (!alive || current.current !== key) return;
      if (kind === 'export') {
        operation.current = exportReceipt(saved, owner);
      } else if (saved) {
        const op = JSON.parse(saved) as PrivacyOperation;
        if (op.owner === owner && op.kind === kind) operation.current = op;
      }
      if (kind === 'export' || operation.current) await refresh();
      if (alive && current.current === key) {
        hydrated.current = true;
        setHistoryKey(key);
      }
    }).catch(() => {
      if (alive && current.current === key) {
        setView(v => ({ ...v, error: 'Your request history could not be checked.' }));
        setHistoryKey(key);
      }
    });
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active' && (kind === 'delete' || hydrated.current)) void refresh();
    });
    return () => { alive = false; hydrated.current = false; active.current?.abort(); subscription.remove(); };
  }, [key, owner, kind, storageKey, refresh]);

  useEffect(() => {
    if (!owner || !kind || view.key !== key || !view.status ||
      ['completed','failed','cancelled','sent_for_delivery','delivery_failed','reconfirmation_required'].includes(view.status.state)) return;
    let remaining = 12;
    const timer = setInterval(() => {
      if (AppState.currentState !== 'active' || remaining <= 0) return;
      remaining -= 1; void refresh();
      // Keep the timer dormant after the budget; foregrounding resets the budget.
    }, 5000);
    const foreground = AppState.addEventListener('change', state => { if (state === 'active') { remaining = 12; void refresh(); } });
    return () => { clearInterval(timer); foreground.remove(); };
  }, [owner, kind, key, view.key, view.status?.state, refresh]);

  const prepare = useCallback(async (appleAuthorizationCode?: string) => {
    if (!owner || !kind || writing.current || current.current !== key) return;
    if (!hydrated.current) {
      return 'Please wait a moment and try again.';
    }
    writing.current = true; active.current?.abort(); const controller = new AbortController(); active.current = controller;
    setView(v => ({ ...v, key, busy: true, error: null }));
    try {
      if (kind === 'export' && view.error && !view.status) {
        const recovered = await recoverExport(controller);
        if (current.current !== key || controller.signal.aborted || recovered) return;
      }
      if (kind === 'export' && operation.current && !/^[\w-]{43}$/.test(operation.current.recovery)) {
        return 'Please finish this request on the device where you started it, or contact privacy support.';
      }
      const op = operation.current ?? await newPrivacyOperation(owner, kind);
      if (current.current !== key || controller.signal.aborted) return;
      if (kind === 'export' && !operation.current) {
        const previous = exportReceipt(await SecureStore.getItemAsync(storageKey), owner);
        if (current.current !== key || controller.signal.aborted) return;
        if (previous) await SecureStore.setItemAsync(`${storageKey}.previous`, JSON.stringify(previous));
        if (current.current !== key || controller.signal.aborted) return;
      }
      await SecureStore.setItemAsync(storageKey, JSON.stringify(op));
      if (current.current !== key || controller.signal.aborted) return;
      operation.current = op;
      const result = await privacyRequest(owner, 'privacy-verification', controller.signal, { operationId: op.id, kind,
        ...(kind === 'delete' && appleAuthorizationCode ? { appleAuthorizationCode } : {}) });
      if (typeof result?.confirmation !== 'string' || (kind === 'export' && typeof result.destination !== 'string')) throw Error('Invalid confirmation');
      if (current.current !== key || controller.signal.aborted) return;
      exportPrepared.current = kind === 'export';
      setView(v => ({ ...v, confirmation: result.confirmation, destination: result.destination,
        subscriptionProviders: Array.isArray(result.subscriptionProviders) ? result.subscriptionProviders.filter((p: unknown) => typeof p === 'string') : null, error: null }));
    } catch (error) {
      const message = error instanceof PrivacyRequestError && error.reason === 'reauthentication_required'
        ? 'Please sign in again to confirm your identity.' : error instanceof PrivacyRequestError && error.reason === 'verified_email_required'
          ? 'Please verify your account email before requesting an export.' : 'We couldn’t verify this request. Please check back later.';
      if (current.current === key && !controller.signal.aborted) {
        setView(v => ({ ...v, error: message }));
        return message;
      }
    } finally { if (current.current === key && active.current === controller) { writing.current = false; setView(v => ({ ...v, busy: false })); } }
  }, [owner, kind, key, storageKey, view.error, view.status, recoverExport]);
  const submit = useCallback(async () => {
    const op = operation.current;
    if (!op || !view.confirmation || writing.current || current.current !== key || view.status && view.status.state !== 'reconfirmation_required') return;
    writing.current = true; active.current?.abort(); const controller = new AbortController(); active.current = controller;
    setView(v => ({ ...v, busy: true, error: null }));

    try {
      // Persist the capability before sending. It proves nothing until status is verified.
      if (op.kind === 'delete') await rememberPrivacyRecovery(op, false, () => current.current === key && !controller.signal.aborted);
      if (current.current !== key || controller.signal.aborted) return;
      const result = await privacyRequest(op.owner, op.kind, controller.signal, { operationId: op.id, confirmation: view.confirmation, recovery: op.recovery });
      const status = parsePrivacyStatus(result, op);
      if (current.current !== key || controller.signal.aborted) return;
      if (op.kind === 'export') trackedExport.current = op.id;
      else await rememberPrivacyRecovery(op, true, () => current.current === key && !controller.signal.aborted);
      if (current.current === key && !controller.signal.aborted) setView(v => ({ ...v, status, lastFailedExport: null, confirmation: null }));
    } catch (error) {
      if (current.current !== key || controller.signal.aborted) return;
      const limited = op.kind === 'export' && error instanceof PrivacyRequestError && error.reason === 'export_limit';
      if (op.kind === 'export') {
        // Keep confirmation and loading together until an uncertain POST is reconciled.
        try {
          if (limited) {
            trackedExport.current = null;
            operation.current = null;
            await SecureStore.deleteItemAsync(storageKey);
            if (current.current !== key || controller.signal.aborted) return;
            if (await recoverExport(controller)) return;
          } else {
            // Track this ID for subsequent reads even if the network is still down.
            trackedExport.current = op.id;
            const status = await readOperation(op, controller);
            if (current.current !== key || controller.signal.aborted) return;
            if (status) {
              setView(v => ({ ...v, status, lastFailedExport: null, confirmation: null, error: null }));
              return;
            }
          }
        } catch { /* Show the unconfirmed or limit message below. Never repeat the POST. */ }
      }
      if (current.current === key && !controller.signal.aborted) {
        const message = limited
          ? 'You’ve already requested your data in the last 24 hours. Please try again later.'
          : 'We couldn’t confirm your request yet.';
        setView(v => ({ ...v, confirmation: null, error: message }));
        return message;
      }
    } finally {
      if (current.current === key && active.current === controller) {
        writing.current = false;
        setView(v => ({ ...v, busy: false }));
        exportPrepared.current = false;
        if (op.kind === 'delete') void refresh();
      }
    }
  }, [key, view.confirmation, view.status, refresh, recoverExport, readOperation, storageKey]);
  return { ...(view.key === key ? view : { status: null, lastFailedExport: null, busy: false, error: null, destination: null, confirmation: null, subscriptionProviders: null }), historyReady: historyKey === key, prepare, submit, refresh };
}
