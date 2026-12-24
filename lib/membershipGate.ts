type Summary = { isPro: boolean; currentPeriodEnd: string | null };
export type MembershipMode = 'checking' | 'member' | 'recovery';

// One instance per signed-in, onboarded session. The recovery screen owns
// store work and retries while the app's protected routes are unmounted.
export function watchMembership(
  owner: string,
  read: (owner: string, includeFreeze: false) => Promise<Summary>,
  publish: (mode: MembershipMode) => void,
  timeoutMs: number,
) {
  let mode: MembershipMode = 'checking';
  let disposed = false;
  let generation = 0;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let pending = false;
  let end = 0;

  function transition(next: MembershipMode) {
    if (mode !== next) {
      mode = next;
      publish(next);
    }
  }

  function schedule() {
    if (disposed || !end) return;
    const remaining = end - Date.now();
    if (remaining <= 0) {
      transition('checking');
      check();
      return;
    }
    // Annual subscriptions exceed the native timer range.
    expiry = setTimeout(schedule, Math.min(remaining, 2_147_483_647));
  }

  function accept(periodEnd: string | null) {
    clearTimeout(expiry);
    const date = Date.parse(periodEnd ?? '');
    // A billing period is only a refresh hint. A separate grant can outlast it.
    end = date > Date.now() ? date : 0;
    transition('member');
    schedule();
  }

  function check() {
    if (disposed || mode === 'recovery') return;
    if (end && Date.now() >= end) transition('checking');
    if (pending) return;
    pending = true;
    const request = ++generation;
    const finish = (status?: Summary) => {
      if (disposed || generation !== request) return;
      generation++;
      pending = false;
      clearTimeout(deadline);
      clearTimeout(expiry);
      if (status?.isPro === true) accept(status.currentPeriodEnd);
      else transition('recovery');
    };
    // The fetch timeout alone does not cover waiting for the auth session.
    deadline = setTimeout(() => finish(), timeoutMs);
    void read(owner, false).then(finish, () => finish());
  }

  check();
  return {
    resume: () => check(),
    verified(account: string, periodEnd: string | null) {
      if (!disposed && account === owner && mode === 'recovery') accept(periodEnd);
    },
    dispose() {
      disposed = true;
      clearTimeout(expiry);
      clearTimeout(deadline);
    },
  };
}
