import * as Sentry from '@sentry/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { initSentry, scrubEvent } from './sentry.js';

vi.mock('@sentry/react', () => ({ init: vi.fn(), setTag: vi.fn(), setUser: vi.fn() }));

describe('initSentry', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does nothing without a DSN', () => {
    expect(initSentry({}, 'abc')).toBe(false);
    expect(initSentry({ VITE_SENTRY_DSN: ' ' }, 'abc')).toBe(false);
    expect(Sentry.init).not.toHaveBeenCalled();
  });

  it('starts with the app tag, release and no replay', () => {
    const on = initSentry(
      { VITE_SENTRY_DSN: 'https://key@o1.ingest.sentry.io/1', VITE_SENTRY_ENVIRONMENT: 'staging' },
      'abc123',
    );
    expect(on).toBe(true);
    expect(Sentry.init).toHaveBeenCalledWith(
      expect.objectContaining({ environment: 'staging', release: 'abc123' }),
    );
    expect(vi.mocked(Sentry.init).mock.calls[0]?.[0]).not.toHaveProperty('replaysSessionSampleRate');
    expect(Sentry.setTag).toHaveBeenCalledWith('app', 'admin');
  });

  it('scrubs body, cookies and auth headers', () => {
    const out = scrubEvent({
      request: { data: 'x', cookies: { a: 'b' }, headers: { Authorization: 'Bearer t', Accept: '*/*' } },
    } as never) as { request: { data?: string; cookies?: unknown; headers: object } };
    expect(out.request.data).toBeUndefined();
    expect(out.request.cookies).toBeUndefined();
    expect(out.request.headers).toEqual({ Accept: '*/*' });
  });
});
