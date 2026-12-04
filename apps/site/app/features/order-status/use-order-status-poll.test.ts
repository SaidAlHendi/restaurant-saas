// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PublicOrderPayload } from '@app/shared';

import { ORDER_POLL_MS, useOrderStatusPoll } from './use-order-status-poll.js';

const URL_UNDER_TEST = 'https://api.example.com/v1/public/orders/token';

const order: PublicOrderPayload = {
  status: 'preparing',
  pickupNumber: 12,
  orderNumber: 40,
  items: [{ name: { en: 'Shawarma' }, quantity: 2 }],
  branchName: 'Main',
  serverTime: '2026-04-01T10:00:00.000Z',
};

const json = (body: PublicOrderPayload, etag: string) =>
  new Response(JSON.stringify(body), { status: 200, headers: { etag } });
const unchanged = () => new Response(null, { status: 304 });

let hidden = false;
function setHidden(value: boolean): void {
  hidden = value;
  document.dispatchEvent(new Event('visibilitychange'));
}

const fetchMock = vi.fn<typeof fetch>();
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

function renderPoll(initialOrder: PublicOrderPayload | null = order) {
  return renderHook(() =>
    useOrderStatusPoll({ url: URL_UNDER_TEST, initialOrder, initialEtag: '"v1"' }),
  );
}

describe('useOrderStatusPoll', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    hidden = false;
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(() => Promise.resolve(unchanged()));
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    fetchMock.mockReset();
  });

  it('asks every 5 seconds with the last ETag', async () => {
    fetchMock.mockResolvedValueOnce(json({ ...order, status: 'ready' }, '"v2"'));
    const { result } = renderPoll();
    await wait(ORDER_POLL_MS - 1);
    expect(fetchMock).not.toHaveBeenCalled();
    await wait(1);
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toEqual({ 'If-None-Match': '"v1"' });
    expect(result.current.order?.status).toBe('ready');
    await wait(ORDER_POLL_MS);
    expect(fetchMock.mock.calls[1]?.[1]?.headers).toEqual({ 'If-None-Match': '"v2"' });
    expect(result.current.order?.status).toBe('ready');
  });

  it('pauses while the tab is hidden and asks at once when it returns', async () => {
    renderPoll();
    act(() => {
      setHidden(true);
    });
    await wait(ORDER_POLL_MS * 5);
    expect(fetchMock).not.toHaveBeenCalled();
    act(() => {
      setHidden(false);
    });
    await wait(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await wait(ORDER_POLL_MS);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each(['completed', 'cancelled'] as const)('stops once the order is %s', async (status) => {
    fetchMock.mockResolvedValueOnce(json({ ...order, status }, '"v2"'));
    renderPoll();
    await wait(ORDER_POLL_MS);
    await wait(ORDER_POLL_MS * 5);
    act(() => {
      setHidden(false);
    });
    await wait(ORDER_POLL_MS);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    [404, 'notFound'],
    [410, 'unavailable'],
  ] as const)('stops on %i', async (status, problem) => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status }));
    const { result } = renderPoll();
    await wait(ORDER_POLL_MS);
    await wait(ORDER_POLL_MS * 3);
    expect(result.current.problem).toBe(problem);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps the order on screen and retries after a failure', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 429 }));
    const { result } = renderPoll();
    await wait(ORDER_POLL_MS);
    expect(result.current).toMatchObject({ problem: 'offline', order });
    await wait(ORDER_POLL_MS);
    expect(result.current.problem).toBe('offline');
    await wait(ORDER_POLL_MS);
    expect(result.current.problem).toBeNull();
  });

  it('asks straight away when the server render had no order', async () => {
    fetchMock.mockResolvedValueOnce(json(order, '"v2"'));
    const { result } = renderPoll(null);
    await wait(0);
    expect(result.current.order?.orderNumber).toBe(40);
  });
});
