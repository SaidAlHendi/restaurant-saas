// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ORDER_STATUS_COPY } from './content.js';
import { PushNotifications } from './PushNotifications.js';
import { usePushNotifications } from './use-push-notifications.js';

const ORDER_URL = 'https://api.example.com/v1/public/orders/tok';
const PUBLIC_KEY = 'AQID';
const copy = ORDER_STATUS_COPY.en.push;

const fetchMock = vi.fn<typeof fetch>();
const requestPermission = vi.fn<() => Promise<NotificationPermission>>();
const subscribe = vi.fn();
const getSubscription = vi.fn();
const register = vi.fn();
const notification = { permission: 'default' as NotificationPermission, requestPermission };

const browserSubscription = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/1',
  options: { applicationServerKey: new Uint8Array([1, 2, 3]).buffer },
  toJSON: () => ({
    endpoint: 'https://fcm.googleapis.com/fcm/send/1',
    keys: { p256dh: 'p', auth: 'a' },
  }),
  unsubscribe: vi.fn(),
};

function withPush(): void {
  vi.stubGlobal('PushManager', vi.fn());
  vi.stubGlobal('Notification', notification);
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      register,
      ready: Promise.resolve({ pushManager: { subscribe, getSubscription } }),
    },
  });
}

const userAgent = (value: string) => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(value);

function Control({ active = true }: { active?: boolean }) {
  const push = usePushNotifications({ orderUrl: ORDER_URL, locale: 'ar', active });
  return (
    <PushNotifications
      copy={copy}
      state={push.state}
      onEnable={push.enable}
      onDisable={push.disable}
      disableFailed={push.disableFailed}
    />
  );
}

async function show(active?: boolean) {
  render(<Control active={active} />);
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
}

async function tap() {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: copy.enable }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const slot = () => document.querySelector('[data-slot="enable-notifications"]');
const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');

describe('enable notifications', () => {
  beforeEach(() => {
    notification.permission = 'default';
    requestPermission.mockResolvedValue('granted');
    getSubscription.mockResolvedValue(null);
    subscribe.mockResolvedValue(browserSubscription);
    register.mockResolvedValue({});
    fetchMock.mockImplementation((_input, init) =>
      Promise.resolve(
        init?.method === 'POST'
          ? new Response(null, { status: 204 })
          : new Response(JSON.stringify({ publicKey: PUBLIC_KEY }), { status: 200 }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.clearAllMocks();
    window.localStorage.clear();
    delete (navigator as { serviceWorker?: unknown }).serviceWorker;
  });

  it('is hidden, and asks nothing, in a browser without push', async () => {
    await show();
    expect(slot()).not.toBeVisible();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('is hidden when the server has push off, or the order is finished', async () => {
    withPush();
    fetchMock.mockResolvedValue(new Response(null, { status: 404 }));
    await show();
    expect(slot()).not.toBeVisible();
    cleanup();
    await show(false);
    expect(slot()).not.toBeVisible();
  });

  it('asks for permission only after the tap, then subscribes and tells the API', async () => {
    withPush();
    await show();
    expect(requestPermission).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();

    await tap();
    expect(register).toHaveBeenCalledWith('/order-push-sw.js', { scope: '/o/' });
    expect(subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: new Uint8Array([1, 2, 3]),
    });
    expect(posts()).toHaveLength(1);
    expect(posts()[0]?.[0]).toBe(`${ORDER_URL}/push-subscription`);
    expect(JSON.parse(posts()[0]?.[1]?.body as string)).toEqual({
      endpoint: 'https://fcm.googleapis.com/fcm/send/1',
      keys: { p256dh: 'p', auth: 'a' },
      locale: 'ar',
    });
    expect(screen.getByText(copy.enabled)).toBeInTheDocument();
  });

  it('is still enabled after a reload, and registers again', async () => {
    withPush();
    await show();
    await tap();
    cleanup();
    notification.permission = 'granted';
    getSubscription.mockResolvedValue(browserSubscription);
    await show();
    expect(screen.getByText(copy.enabled)).toBeInTheDocument();
    expect(posts()).toHaveLength(2);
    expect(subscribe).toHaveBeenCalledTimes(1);
  });

  it('does not tell the server again when the tab comes back', async () => {
    withPush();
    await show();
    await tap();
    expect(posts()).toHaveLength(1);
    // The browser now remembers the answer.
    notification.permission = 'granted';
    for (let i = 0; i < 3; i += 1) {
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    }
    expect(posts()).toHaveLength(1);
    expect(screen.getByText(copy.enabled)).toBeInTheDocument();
  });

  it('turns notifications off for this order only, and offers to turn them on again', async () => {
    withPush();
    getSubscription.mockResolvedValue(browserSubscription);
    fetchMock.mockImplementation((_input, init) =>
      Promise.resolve(
        init?.method === 'POST' || init?.method === 'DELETE'
          ? new Response(null, { status: 204 })
          : new Response(JSON.stringify({ publicKey: PUBLIC_KEY }), { status: 200 }),
      ),
    );
    await show();
    await tap();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: copy.disable }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const deletes = fetchMock.mock.calls.filter(([, init]) => init?.method === 'DELETE');
    expect(deletes).toHaveLength(1);
    expect(deletes[0]?.[0]).toBe(`${ORDER_URL}/push-subscription`);
    expect(JSON.parse(deletes[0]?.[1]?.body as string)).toEqual({
      endpoint: 'https://fcm.googleapis.com/fcm/send/1',
    });
    // The phone's own subscription stays: another order may use it.
    expect(browserSubscription.unsubscribe).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: copy.enable })).toBeInTheDocument();
    expect(window.localStorage.getItem(`sahtain.push:${ORDER_URL}`)).toBeNull();
  });

  it('says so when turning off fails, and stays on', async () => {
    withPush();
    getSubscription.mockResolvedValue(browserSubscription);
    fetchMock.mockImplementation((_input, init) =>
      Promise.resolve(
        init?.method === 'DELETE'
          ? new Response(null, { status: 500 })
          : init?.method === 'POST'
            ? new Response(null, { status: 204 })
            : new Response(JSON.stringify({ publicKey: PUBLIC_KEY }), { status: 200 }),
      ),
    );
    await show();
    await tap();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: copy.disable }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.getByRole('alert')).toHaveTextContent(copy.disableError);
    expect(screen.getByText(copy.enabled)).toBeInTheDocument();
  });

  it('explains how to unblock, before and after asking', async () => {
    withPush();
    requestPermission.mockResolvedValue('denied');
    await show();
    await tap();
    expect(screen.getByText(copy.blocked)).toBeInTheDocument();
    expect(subscribe).not.toHaveBeenCalled();
    cleanup();
    notification.permission = 'denied';
    await show();
    expect(screen.getByText(copy.blocked)).toBeInTheDocument();
  });

  it('offers another try after an error', async () => {
    withPush();
    subscribe.mockRejectedValueOnce(new Error('no'));
    await show();
    await tap();
    expect(screen.getByRole('alert')).toHaveTextContent(copy.error);
    await tap();
    expect(screen.getByText(copy.enabled)).toBeInTheDocument();
  });

  it('guides an iPhone user to the Home Screen first', async () => {
    userAgent(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    );
    await show();
    expect(screen.getByText(copy.iosSteps[0])).toBeInTheDocument();
    expect(screen.getByText(copy.iosAfter)).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it.each([
    ['Chrome', 'CriOS/120.0.0.0'],
    ['Firefox', 'FxiOS/120.0'],
  ])('guides an iPhone %s user to the Home Screen too', async (_name, token) => {
    userAgent(
      `Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ${token} Mobile/15E148 Safari/604.1`,
    );
    await show();
    expect(screen.getByText(copy.iosAfter)).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('offers the button in the installed iPhone app', async () => {
    userAgent('Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1');
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    withPush();
    await show();
    expect(screen.getByRole('button', { name: copy.enable })).toBeInTheDocument();
  });
});
