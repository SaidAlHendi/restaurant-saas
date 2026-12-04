import { configureStore } from '@reduxjs/toolkit';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { AdminUser } from '@app/shared';
import { Toaster, TooltipProvider } from '@app/ui';

import { baseApi } from '../app/api/base-api.js';
import RestaurantDetailPage from '../features/restaurants/RestaurantDetailPage.js';
import RestaurantsPage from '../features/restaurants/RestaurantsPage.js';
import '../features/restaurants/restaurants.api.js';
import { sessionReducer } from '../features/session/session.slice.js';
import { initI18n } from '../lib/i18n.js';

const ADMIN_ID = '0198f1a2-0000-7000-8000-0000000000aa';
const ORG_ID = '0198f1a2-0000-7000-8000-000000000001';

const listItem = {
  id: ORG_ID,
  name: 'Olive Cafe',
  slug: 'olive-cafe',
  status: 'suspended',
  country: 'SA',
  planKey: 'pro',
  planName: 'Pro',
  ownerName: 'Lina',
  ownerEmail: 'lina@example.com',
  branchCount: 2,
  createdAt: '2026-10-01T10:00:00.000Z',
};

const detail = {
  ...listItem,
  defaultCurrency: 'SAR',
  defaultLocale: 'ar',
  locales: ['ar', 'en'],
  memberCount: 4,
  subscription: {
    status: 'active',
    branchQuantity: 2,
    trialEndsAt: null,
    provider: null,
    currentPeriodEnd: '2026-12-01T00:00:00.000Z',
    canceledAt: null,
    manualPaid: true,
    manualAmountMinor: 3900,
    manualNote: 'Bank transfer',
  },
  grantablePlans: [
    { key: 'menu', name: 'Menu', currency: 'USD' },
    { key: 'restaurant', name: 'Restaurant', currency: 'USD' },
    { key: 'business', name: 'Business', currency: 'USD' },
  ],
  branches: [
    {
      id: '0198f1a2-0000-7000-8000-000000000002',
      name: 'Main',
      slug: 'main',
      isActive: true,
      address: 'King Road 1',
      timezone: 'Asia/Riyadh',
      currency: 'SAR',
      taxRateBp: 1500,
      taxInclusive: true,
      dayStartHour: 4,
      payBeforeSend: false,
      acceptsCard: true,
      pagerEnabled: false,
      supportsDineIn: true,
      supportsTakeaway: true,
      createdAt: '2026-10-01T10:00:00.000Z',
      tableCount: 6,
      devices: [
        {
          id: '0198f1a2-0000-7000-8000-000000000003',
          name: 'Front till',
          status: 'active',
          lastUsedAt: null,
        },
      ],
      ordersLast30Days: 12,
      lastOrderAt: null,
    },
  ],
  displayCurrency: null,
  exchangeRate: null,
  planDetail: { priceMinor: 3900, currency: 'USD', perBranch: true, features: [] },
  orderStats: {
    total: 40,
    last30Days: 12,
    lastOrderAt: null,
    salesLast30Days: [{ currency: 'SAR', amountMinor: 125000 }],
  },
  catalog: { categoryCount: 3, productCount: 24 },
  team: [
    {
      membershipId: '0198f1a2-0000-7000-8000-000000000004',
      name: 'Sami',
      email: null,
      roleKey: 'cashier',
      roleName: 'Cashier',
      status: 'active',
      lastLoginAt: null,
      allBranches: false,
      branchNames: ['Main'],
    },
  ],
  history: [],
};

function stubFetch(
  handler: (url: URL, method: string, sent: unknown) => { status: number; body: unknown },
) {
  const calls: URL[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: Request) => {
      const url = new URL(input.url);
      calls.push(url);
      const text = input.method === 'GET' ? '' : await input.clone().text();
      const { status, body } = handler(
        url,
        input.method,
        text === '' ? undefined : JSON.parse(text),
      );
      return Promise.resolve(
        new Response(JSON.stringify(body), {
          status,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }),
  );
  return calls;
}

function renderAt(path: string, role: AdminUser['role'] = 'super') {
  const store = configureStore({
    reducer: { session: sessionReducer, [baseApi.reducerPath]: baseApi.reducer },
    preloadedState: {
      session: {
        accessToken: 'token',
        bootstrapDone: true,
        admin: { id: ADMIN_ID, email: 'a@sahtain.test', name: 'Admin', role },
      },
    },
    middleware: (gdm) => gdm().concat(baseApi.middleware),
  });
  return render(
    <Provider store={store}>
      <TooltipProvider>
        <Toaster theme="cupcake" dir="ltr" />
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/restaurants" element={<RestaurantsPage />} />
            <Route path="/restaurants/:id" element={<RestaurantDetailPage />} />
          </Routes>
        </MemoryRouter>
      </TooltipProvider>
    </Provider>,
  );
}

describe('restaurants pages', () => {
  beforeAll(async () => {
    await initI18n();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('lists restaurants from the API and sends URL filters as query params', async () => {
    const calls = stubFetch(() => ({
      status: 200,
      body: { items: [listItem], page: 1, pageSize: 20, total: 1 },
    }));
    renderAt('/restaurants?q=olive&status=suspended');

    expect(await screen.findByRole('link', { name: 'Olive Cafe' })).toHaveAttribute(
      'href',
      `/restaurants/${ORG_ID}`,
    );
    expect(screen.getByText('lina@example.com')).toBeInTheDocument();
    expect(document.querySelector('[data-status="suspended"]')).toHaveTextContent('Suspended');
    const url = calls[0];
    expect(url?.pathname).toBe('/v1/admin/orgs');
    expect(url?.searchParams.get('q')).toBe('olive');
    expect(url?.searchParams.get('status')).toBe('suspended');
    expect(url?.searchParams.get('page')).toBe('1');
  });

  it('shows the empty state when nothing matches', async () => {
    stubFetch(() => ({ status: 200, body: { items: [], page: 1, pageSize: 20, total: 0 } }));
    renderAt('/restaurants?q=zzz');
    expect(await screen.findByText('No matching restaurants')).toBeInTheDocument();
  });

  it('shows the detail page with owner and plan', async () => {
    stubFetch(() => ({ status: 200, body: detail }));
    renderAt(`/restaurants/${ORG_ID}`);
    expect(await screen.findByRole('heading', { name: /Olive Cafe/ })).toBeInTheDocument();
    expect(screen.getAllByText('lina@example.com').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Pro').length).toBeGreaterThan(0);
    // Each tab shows its own part of the restaurant.
    const openTab = (name: string) => {
      fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });
    };
    openTab('Branches');
    expect(screen.getByText('King Road 1')).toBeInTheDocument();
    expect(screen.getByText('Front till')).toBeInTheDocument();
    openTab('Team');
    expect(screen.getByText('Sami')).toBeInTheDocument();
    openTab('History');
    expect(screen.getByText('No admin has changed this restaurant yet.')).toBeInTheDocument();
    // The recorded manual payment shows on the billing tab.
    openTab('Billing');
    expect(screen.getByText('Paid')).toBeInTheDocument();
    expect(screen.getByText('Bank transfer')).toBeInTheDocument();
  });

  it('requires a reason, then reactivates and updates the status in the detail', async () => {
    let status = 'suspended';
    const sent: unknown[] = [];
    stubFetch((url, method, body) => {
      if (method === 'PATCH') {
        expect(url.pathname).toBe(`/v1/admin/orgs/${ORG_ID}/status`);
        sent.push(body);
        status = 'active';
      }
      return { status: 200, body: { ...detail, status } };
    });
    renderAt(`/restaurants/${ORG_ID}`);

    fireEvent.click(await screen.findByRole('button', { name: 'Reactivate' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Reactivate Olive Cafe?');
    const confirm = within(dialog).getByRole('button', { name: 'Reactivate' });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: 'ab' } });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(/Reason/), {
      target: { value: '  Paid by bank transfer  ' },
    });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);

    await waitFor(() => {
      expect(document.querySelector('[data-status="active"]')).toHaveTextContent('Active');
    });
    expect(sent).toEqual([{ status: 'active', reason: 'Paid by bank transfer' }]);
    expect(screen.getByRole('button', { name: 'Suspend' })).toBeEnabled();
  });

  it('suspends with a destructive confirm and sends the reason', async () => {
    const sent: unknown[] = [];
    let status = 'active';
    stubFetch((_url, method, body) => {
      if (method === 'PATCH') {
        sent.push(body);
        status = 'suspended';
      }
      return { status: 200, body: { ...detail, status } };
    });
    renderAt(`/restaurants/${ORG_ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Suspend' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Reason/), {
      target: { value: 'Abuse reports' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Suspend' }));
    await waitFor(() => {
      expect(document.querySelector('[data-status="suspended"]')).toHaveTextContent('Suspended');
    });
    expect(sent).toEqual([{ status: 'suspended', reason: 'Abuse reports' }]);
  });

  it.each([
    [403, 'Only super admins can change'],
    [404, 'no longer exists'],
    [409, 'already changed'],
    [422, 'cancelled restaurant cannot be changed'],
  ])('shows a readable message for a %s answer', async (code, text) => {
    stubFetch((_url, method) =>
      method === 'PATCH'
        ? { status: code, body: { error: { code: 'X', message: 'x' } } }
        : { status: 200, body: { ...detail, status: 'active' } },
    );
    renderAt(`/restaurants/${ORG_ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Suspend' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: 'Because' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Suspend' }));
    expect(await screen.findByText(new RegExp(text))).toBeInTheDocument();
  });

  it('does nothing when the dialog is cancelled', async () => {
    const calls: string[] = [];
    stubFetch((url, method) => {
      if (method === 'PATCH') calls.push(url.pathname);
      return { status: 200, body: { ...detail, status: 'active' } };
    });
    renderAt(`/restaurants/${ORG_ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Suspend' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }),
    );
    expect(calls).toEqual([]);
  });

  it('disables the button for non-super admins and hides it for cancelled restaurants', async () => {
    stubFetch(() => ({ status: 200, body: { ...detail, status: 'active' } }));
    renderAt(`/restaurants/${ORG_ID}`, 'support');
    expect(await screen.findByRole('button', { name: 'Suspend' })).toBeDisabled();
    cleanup();

    stubFetch(() => ({ status: 200, body: { ...detail, status: 'cancelled' } }));
    renderAt(`/restaurants/${ORG_ID}`, 'super');
    await screen.findByRole('heading', { name: /Olive Cafe/ });
    expect(screen.queryByRole('button', { name: 'Suspend' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reactivate' })).toBeNull();
  });

  it('has Arabic strings for the status dialog and errors', async () => {
    const [{ default: en }, { default: ar }] = await Promise.all([
      import('../locales/en.json'),
      import('../locales/ar.json'),
    ]);
    for (const key of Object.keys(en.restaurants)) {
      expect(ar.restaurants, key).toHaveProperty(key);
    }
  });

  it('opens the activate dialog on the current plan', async () => {
    stubFetch(() => ({ status: 200, body: { ...detail, status: 'active', planKey: 'business' } }));
    renderAt(`/restaurants/${ORG_ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Activate plan' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('combobox')).toHaveTextContent('Business');
  });

  it('shows not-found for a 404', async () => {
    stubFetch(() => ({ status: 404, body: { code: 'NOT_FOUND' } }));
    renderAt(`/restaurants/${ORG_ID}`);
    await waitFor(() => {
      expect(screen.getByText('Restaurant not found')).toBeInTheDocument();
    });
  });
});
