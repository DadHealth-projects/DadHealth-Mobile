import MessageModal from '../ui/MessageModal';
import React, { useEffect, useRef, useState } from 'react';

import { celebrationText, newlyEarnedBadges, type EarnedBadge } from '../../lib/badgeCelebration';
import { readSeenBadges, writeSeenBadges } from '../../lib/offlineStorage';

/** Brief 07: a short celebratory message when a server-awarded badge is earned. */
export default function BadgeCelebration({ userId, badges, deferred }: { deferred: boolean; userId: string; badges: readonly EarnedBadge[] | null }) {
  const [fresh, setFresh] = useState<EarnedBadge[]>([]);
  const owner = useRef(userId);
  owner.current = userId;
  const names = badges ? badges.map((badge) => badge.name).sort().join('\n') : null;

  useEffect(() => { setFresh([]); }, [userId]);

  useEffect(() => {
    if (!badges || names === null) return;
    let active = true;
    void (async () => {
      const seen = await readSeenBadges(userId).catch(() => undefined);
      if (!active || owner.current !== userId || seen === undefined) return;
      const next = newlyEarnedBadges(badges, seen);
      if (next.length) setFresh(next);
      // Record the baseline (or the celebrated badges) so each is shown once.
      if (seen === null || next.length) await writeSeenBadges(userId, badges.map((badge) => badge.name)).catch(() => undefined);
    })();
    return () => { active = false; };
    // names captures the content of badges, so equal lists do not re-run.
  }, [names, userId]);

  const message = celebrationText(fresh);
  return <MessageModal title="New badge" success deferred={deferred} message={message}
    dismissLabel="Nice" onDismissed={() => setFresh([])} />;
}
