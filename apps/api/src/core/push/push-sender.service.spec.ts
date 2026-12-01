import type { Env } from '../../config/env';
import type { OutboxEventRow } from '../outbox/event-publisher';

import { isAllowedPushEndpoint } from './push-endpoint';
import { PushSenderService } from './push-sender.service';
import type { PushTransport } from './push-transport';
import type { PendingSubscription, PushRepository } from './push.repository';

const VAPID = {
  VAPID_PUBLIC_KEY: 'public',
  VAPID_PRIVATE_KEY: 'private',
  VAPID_SUBJECT: 'mailto:support@example.com',
} as Env;

const event = { orgId: 'org', aggregateId: 'order' } as OutboxEventRow;

const subscription = (id: string): PendingSubscription => ({
  id,
  endpoint: `https://fcm.googleapis.com/fcm/send/${id}`,
  p256dh: 'p256dh',
  auth: 'auth',
  locale: 'en',
});

const failure = (statusCode?: number) =>
  Object.assign(new Error('boom https://fcm.googleapis.com/secret'), { statusCode });

function setup(ids: string[], env: Env = VAPID, status = 'ready') {
  const waiting = new Map(ids.map((id) => [id, subscription(id)]));
  const removed: string[] = [];
  const repo = {
    findOrder: jest.fn(() =>
      Promise.resolve({ status, publicToken: 'tok', orderNumber: 40, pagerNumber: 12 }),
    ),
    listPending: jest.fn(() => Promise.resolve([...waiting.values()])),
    markNotified: jest.fn((id: string) => Promise.resolve(void waiting.delete(id))),
    remove: jest.fn((id: string) => {
      removed.push(id);
      return Promise.resolve(void waiting.delete(id));
    }),
  };
  const send = jest.fn<Promise<unknown>, [{ endpoint: string }, string, unknown]>(() =>
    Promise.resolve({}),
  );
  const sender = new PushSenderService(
    env,
    repo as unknown as PushRepository,
    { sendNotification: send } as unknown as PushTransport,
  );
  const sentTo = () => send.mock.calls.map(([target]) => target.endpoint.split('/').pop());
  return { sender, send, sentTo, removed, waiting };
}

/** Fails the listed subscriptions with their status code; the others succeed. */
function failFor(
  send: ReturnType<typeof setup>['send'],
  codes: Record<string, number | undefined>,
) {
  send.mockImplementation((target) => {
    const id = target.endpoint.split('/').pop() ?? '';
    return id in codes ? Promise.reject(failure(codes[id])) : Promise.resolve({});
  });
}

describe('PushSenderService', () => {
  it('sends once per subscription, with an hour to live and high urgency', async () => {
    const { sender, send, sentTo } = setup(['a', 'b']);
    await sender.handle(event);
    await sender.handle(event);
    expect(sentTo()).toEqual(['a', 'b']);
    expect(send.mock.calls[0]?.[2]).toMatchObject({ TTL: 3600, urgency: 'high' });
  });

  it('puts only the pickup number and the page address in the payload', async () => {
    const { sender, send } = setup(['a']);
    await sender.handle(event);
    expect(JSON.parse(send.mock.calls[0]?.[1] ?? '{}')).toEqual({
      pickupNumber: 12,
      title: 'Your order is ready!',
      body: 'Pickup number 12. Please collect it at the counter.',
      url: '/o/tok',
      tag: 'order-40',
      lang: 'en',
      dir: 'ltr',
    });
  });

  it('retries after a 5xx without resending to those already notified', async () => {
    const { sender, send, sentTo, removed } = setup(['a', 'b', 'c']);
    failFor(send, { b: 503 });
    await expect(sender.handle(event)).rejects.toThrow('push delivery failed for 1 of 3 (503)');
    expect(sentTo()).toEqual(['a', 'b', 'c']);

    send.mockClear();
    failFor(send, {});
    await sender.handle(event);
    expect(sentTo()).toEqual(['b']);
    expect(removed).toEqual([]);
  });

  it.each([undefined, 408, 429, 500])('keeps the subscription after %s', async (code) => {
    const { sender, send, removed, waiting } = setup(['a']);
    failFor(send, { a: code });
    const error = await sender.handle(event).catch((e: unknown) => e as Error);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toContain('https://');
    expect(removed).toEqual([]);
    expect(waiting.has('a')).toBe(true);
  });

  it.each([400, 403, 404, 410])('deletes the subscription after %s', async (code) => {
    const { sender, send, removed } = setup(['a', 'b']);
    failFor(send, { a: code });
    await sender.handle(event);
    expect(removed).toEqual(['a']);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('sends nothing when push is not configured', async () => {
    const { sender, send } = setup(['a'], {} as Env);
    await sender.handle(event);
    expect(send).not.toHaveBeenCalled();
  });

  it('sends nothing when the order is no longer ready', async () => {
    const { sender, send } = setup(['a'], VAPID, 'preparing');
    await sender.handle(event);
    expect(send).not.toHaveBeenCalled();
  });
});

describe('isAllowedPushEndpoint', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/abc',
    'https://db5p.notify.windows.com/w/?token=abc',
  ])('allows %s', (url) => {
    expect(isAllowedPushEndpoint(url)).toBe(true);
  });

  it.each([
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://example.com/push',
    'https://fcm.googleapis.com.evil.com/abc',
    'https://evilpush.apple.com/abc',
    'https://fcm.googleapis.com:8443/abc',
    'https://user@fcm.googleapis.com/abc',
    'https://127.0.0.1/abc',
    'https:\\\\evil.com\\@fcm.googleapis.com/abc',
    'not a url',
  ])('rejects %s', (url) => {
    expect(isAllowedPushEndpoint(url)).toBe(false);
  });
});
