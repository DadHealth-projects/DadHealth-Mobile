const listeners = new Set<(owner: string) => void>();
export function subscribeHealthDataChanges(listener: (owner: string) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function notifyHealthDataChanged(owner: string) {
  for (const listener of listeners) {
    try { listener(owner); } catch { /* A view must not fail a completed health save. */ }
  }
}
