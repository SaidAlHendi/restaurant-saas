import * as Sentry from '@sentry/react';
import type { ErrorEvent } from '@sentry/react';

import type { RootState } from '../app/store.js';

const SECRET_HEADERS = new Set(['authorization', 'cookie', 'set-cookie']);

/** Drops anything private from an event before it leaves the browser. */
export function scrubEvent<T extends ErrorEvent>(event: T): T {
  const request = event.request;
  if (request) {
    delete request.data;
    delete request.cookies;
    delete request.query_string;
    if (request.headers) {
      request.headers = Object.fromEntries(
        Object.entries(request.headers).filter(([name]) => !SECRET_HEADERS.has(name.toLowerCase())),
      );
    }
  }
  return event;
}

type SentryEnv = {
  VITE_SENTRY_DSN?: string;
  VITE_SENTRY_ENVIRONMENT?: string;
};

/** Starts Sentry only when VITE_SENTRY_DSN is set. Session Replay is not enabled. */
export function initSentry(
  env: SentryEnv = import.meta.env,
  release: string = __SENTRY_RELEASE__,
): boolean {
  const dsn = env.VITE_SENTRY_DSN?.trim();
  if (!dsn) {
    return false;
  }
  Sentry.init({
    dsn,
    environment: env.VITE_SENTRY_ENVIRONMENT?.trim() || 'development',
    release: release || undefined,
    // SDK v11 replaced `sendDefaultPii` with `dataCollection`; these are the strict equivalents.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: { deny: [...SECRET_HEADERS] },
      httpBodies: [],
      urlQueryParams: false,
    },
    beforeSend: scrubEvent,
  });
  Sentry.setTag('app', 'web');
  return true;
}

/** Keeps the Sentry user ({ id } only, never an email) and tags in step with the session. */
export function bindSentryToStore(store: {
  getState: () => RootState;
  subscribe: (listener: () => void) => () => void;
}): void {
  let last = '';
  const sync = () => {
    const state = store.getState().session;
    const userId = state.user?.id ?? null;
    const orgId = state.org?.id ?? null;
    const key = `${userId ?? ''}|${orgId ?? ''}`;
    if (key === last) {
      return;
    }
    last = key;
    Sentry.setUser(userId ? { id: userId } : null);
    Sentry.setTag('orgId', orgId ?? undefined);
  };
  sync();
  store.subscribe(sync);
}
