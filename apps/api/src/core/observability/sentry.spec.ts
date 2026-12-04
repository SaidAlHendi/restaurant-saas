jest.mock('@sentry/nestjs', () => ({
  init: jest.fn(),
  captureException: jest.fn(),
  withScope: jest.fn(),
  getIsolationScope: jest.fn(),
}));

import * as Sentry from '@sentry/nestjs';
import type { ErrorEvent } from '@sentry/nestjs';

import { initSentry, scrubEvent } from './sentry';

describe('initSentry', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('does nothing without a DSN', () => {
    expect(initSentry({})).toBe(false);
    expect(initSentry({ SENTRY_DSN: '  ' })).toBe(false);
    expect(Sentry.init).not.toHaveBeenCalled();
  });

  it('starts with safe defaults when a DSN is set', () => {
    expect(initSentry({ SENTRY_DSN: 'https://key@o1.ingest.sentry.io/1' })).toBe(true);
    expect(Sentry.init).toHaveBeenCalledWith(
      expect.objectContaining({
        environment: 'development',
        tracesSampleRate: 0,
        dataCollection: expect.objectContaining({ userInfo: false, httpBodies: [] }) as unknown,
        beforeSend: scrubEvent,
      }),
    );
  });

  it('reads environment, release and sample rate', () => {
    initSentry({
      SENTRY_DSN: 'https://key@o1.ingest.sentry.io/1',
      SENTRY_ENVIRONMENT: 'staging',
      SENTRY_RELEASE: 'abc123',
      SENTRY_TRACES_SAMPLE_RATE: '0.25',
    });
    expect(Sentry.init).toHaveBeenCalledWith(
      expect.objectContaining({
        environment: 'staging',
        release: 'abc123',
        tracesSampleRate: 0.25,
      }),
    );
  });
});

describe('scrubEvent', () => {
  it('removes body, cookies, auth headers, query string and URL tokens', () => {
    const event = {
      type: undefined,
      request: {
        url: 'https://api.example.com/v1/public/orders/SECRETTOKEN/push-subscription?x=1',
        query_string: 'x=1',
        data: { password: 'hunter2', pin: '1234' },
        cookies: { refresh: 'abc' },
        headers: { Authorization: 'Bearer x', Cookie: 'refresh=abc', 'User-Agent': 'jest' },
      },
    } as unknown as ErrorEvent;
    const out = scrubEvent(event);
    expect(out.request?.data).toBeUndefined();
    expect(out.request?.cookies).toBeUndefined();
    expect(out.request?.query_string).toBeUndefined();
    expect(out.request?.headers).toEqual({ 'User-Agent': 'jest' });
    expect(out.request?.url).not.toContain('SECRETTOKEN');
  });
});
