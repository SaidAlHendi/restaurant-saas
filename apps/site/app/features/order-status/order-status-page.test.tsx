// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PublicOrderPayload, PublicOrderStatus } from '@app/shared';

import type { OrderStatusLoaderData } from '../../lib/order-status-loader.server.js';

import { ORDER_STATUS_COPY } from './content.js';
import { OrderStatusView } from './OrderStatusView.js';
import { useOrderStatusPage } from './use-order-status-page.js';
import { ORDER_POLL_MS } from './use-order-status-poll.js';

const chime = vi.hoisted(() => ({ unlock: vi.fn(), play: vi.fn() }));
vi.mock('./ready-chime.js', () => ({ createReadyChime: () => chime }));

const order: PublicOrderPayload = {
  status: 'received',
  pickupNumber: 12,
  orderNumber: 40,
  items: [{ name: { en: 'Shawarma', ar: 'شاورما' }, quantity: 2 }],
  branchName: 'Main',
  serverTime: '2026-04-01T10:00:00.000Z',
};

const loaded = (patch: Partial<OrderStatusLoaderData> = {}): OrderStatusLoaderData => ({
  pollUrl: 'https://api.example.com/v1/public/orders/token',
  order,
  etag: '"v1"',
  problem: null,
  ...patch,
});

function Page({ data, locale }: { data: OrderStatusLoaderData; locale: 'ar' | 'en' }) {
  return <OrderStatusView {...useOrderStatusPage(data, locale)} />;
}

function show(data = loaded(), locale: 'ar' | 'en' = 'en') {
  return render(
    <MemoryRouter>
      <Page data={data} locale={locale} />
    </MemoryRouter>,
  );
}

const withStatus = (status: PublicOrderStatus) => loaded({ order: { ...order, status } });
const current = () => document.querySelector('[aria-current="step"]')?.textContent;
const fetchMock = vi.fn<typeof fetch>();
const vibrate = vi.fn();

describe('order status page', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', fetchMock);
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate });
    chime.unlock.mockResolvedValue(true);
    fetchMock.mockImplementation(() => Promise.resolve(new Response(null, { status: 304 })));
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('shows the pickup number, the current step and the items', () => {
    show();
    expect(screen.getByTestId('pickup-number')).toHaveTextContent('12');
    expect(screen.getByText('Order #40')).toBeInTheDocument();
    expect(screen.getByText('Shawarma')).toBeInTheDocument();
    expect(current()).toBe('Received');
    expect(document.querySelector('[data-slot="enable-notifications"]')).not.toBeVisible();
  });

  it('falls back to the order number without a pager, and speaks Arabic', () => {
    show(loaded({ order: { ...order, pickupNumber: null, status: 'preparing' } }), 'ar');
    expect(screen.getByTestId('pickup-number')).toHaveTextContent('40');
    expect(screen.getByText('شاورما')).toBeInTheDocument();
    expect(current()).toBe('قيد التحضير');
  });

  it('turns green, chimes and vibrates when the order becomes ready', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ ...order, status: 'ready' }), { status: 200 }),
    );
    show();
    expect(document.querySelector('[data-ready="true"]')).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(ORDER_POLL_MS));
    expect(document.querySelector('[data-ready="true"]')).toHaveClass('bg-success');
    expect(screen.getByText(ORDER_STATUS_COPY.en.headline.ready)).toBeInTheDocument();
    expect(chime.play).toHaveBeenCalledTimes(1);
    expect(vibrate).toHaveBeenCalledTimes(1);
  });

  it('unlocks sound from the button', async () => {
    show();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Enable sound' }));
      await Promise.resolve();
    });
    expect(chime.unlock).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Sound is on' })).toBeDisabled();
  });

  it('marks every step done when picked up and offers no sound button', () => {
    show(withStatus('completed'));
    expect(document.querySelectorAll('[data-state="done"]')).toHaveLength(4);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows a cancelled order without progress', () => {
    show(withStatus('cancelled'));
    expect(screen.getByText(ORDER_STATUS_COPY.en.headline.cancelled)).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Order progress' })).toBeNull();
  });

  it('says an unpaid order is waiting for payment, without progress', () => {
    show(withStatus('awaiting_payment'));
    expect(screen.getByText(ORDER_STATUS_COPY.en.headline.awaiting_payment)).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Order progress' })).toBeNull();
  });

  it.each(['notFound', 'unavailable'] as const)('explains a %s link', (problem) => {
    show(loaded({ order: null, etag: null, problem }));
    expect(screen.getByRole('status')).toHaveTextContent(ORDER_STATUS_COPY.en[problem]);
    expect(screen.queryByTestId('pickup-number')).toBeNull();
  });

  it('says when the connection is lost', async () => {
    fetchMock.mockRejectedValue(new TypeError('offline'));
    show();
    await act(() => vi.advanceTimersByTimeAsync(ORDER_POLL_MS));
    expect(screen.getByRole('alert')).toHaveTextContent(ORDER_STATUS_COPY.en.offline);
    expect(screen.getByTestId('pickup-number')).toHaveTextContent('12');
  });
});
