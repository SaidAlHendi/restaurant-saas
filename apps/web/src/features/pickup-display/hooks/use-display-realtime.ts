import { useEffect, useRef, useState } from 'react';

import { apiBaseUrl } from '../../../app/api/base-api.js';
import { createRealtimeClient, type RealtimeState } from '../../../lib/realtime.js';

/**
 * Keeps the customer Ready screen current without polling: the server pushes `display.changed` over a
 * socket that proves itself with the secret display address (no account). `online` is false while the
 * socket is down, so the page can fall back to a slow refresh until it reconnects.
 */
export function useDisplayRealtime(token: string, onChange: () => void): { online: boolean } {
  const [state, setState] = useState<RealtimeState>('connecting');
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (token === '') {
      return undefined;
    }
    const client = createRealtimeClient({
      baseUrl: apiBaseUrl(),
      getAuth: () => ({ displayToken: token }),
      // No session to refresh: a rejected address stays rejected (the page shows "not found").
      refreshToken: () => Promise.resolve(null),
      onState: setState,
      onEvent: () => undefined,
      onDisplayChanged: () => {
        onChangeRef.current();
      },
      onResync: () => {
        onChangeRef.current();
      },
    });
    return () => {
      client.close();
    };
  }, [token]);

  return { online: state === 'online' };
}
