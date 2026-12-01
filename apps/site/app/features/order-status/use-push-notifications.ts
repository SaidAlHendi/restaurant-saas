import { useCallback, useEffect, useRef, useState } from 'react';

import { fetchPushKey, subscribeToOrder, unsubscribeFromOrder } from './push-client.js';
import { needsIosInstall, pushSupported } from './push-support.js';

export type PushState =
  'hidden' | 'iosInstall' | 'ready' | 'busy' | 'enabled' | 'blocked' | 'error';

/** Remembers on this device that the customer asked to be told about this order. */
const storageKey = (orderUrl: string) => `sahtain.push:${orderUrl}`;

function wasEnabled(orderUrl: string): boolean {
  try {
    return window.localStorage.getItem(storageKey(orderUrl)) === '1';
  } catch {
    return false;
  }
}

function rememberEnabled(orderUrl: string): void {
  try {
    window.localStorage.setItem(storageKey(orderUrl), '1');
  } catch {
    // Private window: the button just shows again after a reload.
  }
}

function forgetEnabled(orderUrl: string): void {
  try {
    window.localStorage.removeItem(storageKey(orderUrl));
  } catch {
    // Nothing was stored.
  }
}

/**
 * State of the "Enable notifications" control. Starts hidden, so the server render and browsers
 * without push show nothing.
 */
export function usePushNotifications({
  orderUrl,
  locale,
  active,
}: {
  orderUrl: string;
  locale: 'ar' | 'en';
  /** False once there is nothing left to announce. */
  active: boolean;
}): { state: PushState; enable: () => void; disable: () => void; disableFailed: boolean } {
  const [state, setState] = useState<PushState>('hidden');
  const keyRef = useRef<string | null>(null);
  const busyRef = useRef(false);
  /** The server already has this browser for this order, so a tab focus need not say it again. */
  const syncedRef = useRef(false);
  const [disableFailed, setDisableFailed] = useState(false);

  useEffect(() => {
    if (!active) {
      return;
    }
    let cancelled = false;
    const detect = async (): Promise<PushState> => {
      const install = needsIosInstall();
      if (!install && !pushSupported()) {
        return 'hidden';
      }
      keyRef.current ??= await fetchPushKey(orderUrl);
      const key = keyRef.current;
      if (key === null) {
        return 'hidden';
      }
      if (install) {
        return 'iosInstall';
      }
      if (Notification.permission === 'denied') {
        return 'blocked';
      }
      if (Notification.permission !== 'granted' || !wasEnabled(orderUrl)) {
        return 'ready';
      }
      // Sent again on each visit, in case the server dropped it or the language changed. Once per
      // page load is enough: coming back to the tab does not repeat it.
      if (!syncedRef.current) {
        await subscribeToOrder(orderUrl, key, locale);
        syncedRef.current = true;
      }
      return 'enabled';
    };
    const refresh = (): void => {
      if (document.hidden || busyRef.current) {
        return;
      }
      void detect()
        .catch((): PushState => 'error')
        .then((next) => {
          if (!cancelled && !busyRef.current) {
            setState(next);
          }
        });
    };

    refresh();
    // The customer may unblock notifications in the browser settings and come back.
    document.addEventListener('visibilitychange', refresh);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [active, locale, orderUrl]);

  const enable = useCallback(() => {
    const key = keyRef.current;
    if (key === null || busyRef.current) {
      return;
    }
    busyRef.current = true;
    setState('busy');
    const run = async (): Promise<PushState> => {
      // Must be the first thing after the tap, or iOS refuses to ask.
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        return permission === 'denied' ? 'blocked' : 'ready';
      }
      await subscribeToOrder(orderUrl, key, locale);
      syncedRef.current = true;
      rememberEnabled(orderUrl);
      return 'enabled';
    };
    void run()
      .catch((): PushState => 'error')
      .then((next) => {
        busyRef.current = false;
        setState(next);
      });
  }, [locale, orderUrl]);

  const disable = useCallback(() => {
    if (busyRef.current) {
      return;
    }
    busyRef.current = true;
    setDisableFailed(false);
    void unsubscribeFromOrder(orderUrl)
      .then(() => {
        forgetEnabled(orderUrl);
        syncedRef.current = false;
        setState('ready');
      })
      .catch(() => {
        setDisableFailed(true);
      })
      .finally(() => {
        busyRef.current = false;
      });
  }, [orderUrl]);

  return { state: active ? state : 'hidden', enable, disable, disableFailed };
}
