import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { PublicOrderStatus } from '@app/shared';

import { createReadyChime } from './ready-chime.js';
import { isFinalStatus } from './order-status.utils.js';

const VIBRATION_PATTERN = [300, 150, 300, 150, 300];

/** Keeps the screen on while waiting. Not supported or refused is fine. */
function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) {
      return;
    }
    let released = false;
    let sentinel: WakeLockSentinel | null = null;

    // The browser drops the lock when the tab is hidden, so ask again on return.
    const acquire = (): void => {
      if (document.hidden) {
        return;
      }
      void navigator.wakeLock
        .request('screen')
        .then((lock) => {
          if (released) {
            return lock.release();
          }
          sentinel = lock;
          return undefined;
        })
        .catch(() => undefined);
    };

    acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      released = true;
      document.removeEventListener('visibilitychange', acquire);
      void sentinel?.release().catch(() => undefined);
    };
  }, [active]);
}

/** Sound and vibration when the order turns ready. */
export function useReadyAlerts(status: PublicOrderStatus | null): {
  soundOn: boolean;
  enableSound: () => void;
} {
  const chime = useMemo(() => createReadyChime(), []);
  const [soundOn, setSoundOn] = useState(false);
  const previousRef = useRef(status);

  useEffect(() => {
    const previous = previousRef.current;
    previousRef.current = status;
    if (status === 'ready' && previous !== 'ready') {
      chime.play();
      if ('vibrate' in navigator) {
        navigator.vibrate(VIBRATION_PATTERN);
      }
    }
  }, [chime, status]);

  useWakeLock(status !== null && !isFinalStatus(status));

  const enableSound = useCallback(() => {
    void chime.unlock().then((ok) => {
      setSoundOn(ok);
      if (ok) {
        // Lets the customer hear what to expect, and covers an order that is already ready.
        chime.play();
      }
    });
  }, [chime]);

  return { soundOn, enableSound };
}
