import { describe, expect, it, vi } from 'vitest';

import source from './push-service-worker.js?raw';

type Handler = (event: unknown) => void;

function load(windows: Array<{ url: string; focus: () => Promise<void> }> = []) {
  const handlers: Record<string, Handler> = {};
  const showNotification = vi.fn(() => Promise.resolve());
  const openWindow = vi.fn(() => Promise.resolve());
  const self = {
    addEventListener: (type: string, handler: Handler) => {
      handlers[type] = handler;
    },
    skipWaiting: vi.fn(),
    registration: { showNotification },
    clients: { claim: vi.fn(), matchAll: vi.fn(() => Promise.resolve(windows)), openWindow },
  };
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- runs the worker script as the browser would
  const run = new Function('self', source) as (scope: unknown) => void;
  run(self);

  const dispatch = async (type: string, event: object) => {
    let waiting: Promise<unknown> = Promise.resolve();
    handlers[type]?.({
      ...event,
      waitUntil: (promise: Promise<unknown>) => {
        waiting = promise;
      },
    });
    await waiting;
  };
  return { dispatch, showNotification, openWindow };
}

const click = (url: unknown) => ({ notification: { close: vi.fn(), data: { url } } });

describe('order push service worker', () => {
  it('shows the notification that stays until seen and buzzes again', async () => {
    const worker = load();
    const message = { title: 'Ready', body: 'Pickup 12', tag: 'order-40', url: '/o/tok' };
    await worker.dispatch('push', { data: { json: () => message } });
    expect(worker.showNotification).toHaveBeenCalledWith(
      'Ready',
      expect.objectContaining({
        body: 'Pickup 12',
        icon: '/icon-192.png',
        tag: 'order-40',
        renotify: true,
        requireInteraction: true,
        vibrate: [300, 150, 300, 150, 300],
        data: { url: '/o/tok' },
      }),
    );
  });

  it('still shows something for an unreadable push', async () => {
    const worker = load();
    await worker.dispatch('push', {
      data: {
        json: () => {
          throw new Error('not json');
        },
      },
    });
    expect(worker.showNotification).toHaveBeenCalledWith('Sahtain', expect.anything());
  });

  it('focuses the open order page, whatever its language', async () => {
    const focus = vi.fn(() => Promise.resolve());
    const worker = load([{ url: 'https://site.test/o/tok?lang=ar', focus }]);
    await worker.dispatch('notificationclick', click('/o/tok'));
    expect(focus).toHaveBeenCalled();
    expect(worker.openWindow).not.toHaveBeenCalled();
  });

  it('opens the order page when none is open, and never another address', async () => {
    const worker = load([{ url: 'https://site.test/o/other', focus: vi.fn() }]);
    await worker.dispatch('notificationclick', click('/o/tok'));
    expect(worker.openWindow).toHaveBeenCalledWith('/o/tok');
    await worker.dispatch('notificationclick', click('https://evil.test/'));
    expect(worker.openWindow).toHaveBeenCalledTimes(1);
  });
});
