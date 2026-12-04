import {
  createApi,
  fetchBaseQuery,
  type BaseQueryFn,
  type FetchArgs,
  type FetchBaseQueryError,
} from '@reduxjs/toolkit/query/react';

import { refreshResponseSchema } from '@app/shared';

import type { RootState } from '../store.js';
import {
  setAccessToken,
  setAccountBlocked,
  clearSession,
} from '../../features/session/session.slice.js';
import {
  selectAccessToken,
  selectCurrentBranchId,
} from '../../features/session/session.selectors.js';
import { runAuthRefresh } from '../../lib/auth-refresh-lock.js';

export function apiBaseUrl(): string {
  const fromEnv = import.meta.env.VITE_API_URL;
  return fromEnv && fromEnv.length > 0 ? fromEnv : 'http://localhost:3000';
}

const rawBaseQuery = fetchBaseQuery({
  baseUrl: apiBaseUrl(),
  credentials: 'include',
  prepareHeaders: (headers, { getState }) => {
    const state = getState() as RootState;
    const token = selectAccessToken(state);
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    const branchId = selectCurrentBranchId(state);
    if (branchId) {
      headers.set('X-Branch-Id', branchId);
    }
    return headers;
  },
});

function isAuthRefreshUrl(url: string): boolean {
  return (
    url.includes('/v1/auth/refresh') ||
    url.includes('/v1/auth/login') ||
    url.includes('/v1/auth/signup') ||
    url.includes('/v1/auth/pin-login') ||
    url.includes('/v1/auth/device/')
  );
}

async function performRefresh(api: {
  dispatch: (action: unknown) => unknown;
}): Promise<string | null> {
  const response = await fetch(`${apiBaseUrl()}/v1/auth/refresh`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
  });
  if (!response.ok) {
    api.dispatch(clearSession());
    if (response.status === 403) {
      const body: unknown = await response.json().catch(() => null);
      const blocked = blockedReason({ status: 403, data: body });
      if (blocked) api.dispatch(setAccountBlocked(blocked));
    }
    return null;
  }
  const json: unknown = await response.json();
  const parsed = refreshResponseSchema.safeParse(json);
  if (!parsed.success) {
    api.dispatch(clearSession());
    return null;
  }
  api.dispatch(setAccessToken(parsed.data.accessToken));
  return parsed.data.accessToken;
}

/** The API refuses every call of a suspended or cancelled restaurant with one of these codes. */
function blockedReason(error: FetchBaseQueryError | undefined): 'suspended' | 'cancelled' | null {
  if (error?.status !== 403 || typeof error.data !== 'object' || error.data === null) return null;
  const code = (error.data as { error?: { code?: unknown } }).error?.code;
  if (code === 'ORG_SUSPENDED') return 'suspended';
  if (code === 'ORG_CANCELLED') return 'cancelled';
  return null;
}

const baseQueryWithReauth: BaseQueryFn<string | FetchArgs, unknown, FetchBaseQueryError> = async (
  args,
  api,
  extraOptions,
) => {
  let result = await rawBaseQuery(args, api, extraOptions);
  const blocked = blockedReason(result.error);
  if (blocked) api.dispatch(setAccountBlocked(blocked));
  if (result.error?.status !== 401) {
    return result;
  }

  const url = typeof args === 'string' ? args : args.url;
  if (isAuthRefreshUrl(url)) {
    return result;
  }

  const newToken = await runAuthRefresh(() => performRefresh(api));
  if (!newToken) {
    return result;
  }

  result = await rawBaseQuery(args, api, extraOptions);
  return result;
};

export const baseApi = createApi({
  reducerPath: 'api',
  baseQuery: baseQueryWithReauth,
  tagTypes: [
    'Health',
    'Me',
    'Category',
    'Product',
    'ModifierGroup',
    'DiningTable',
    'PosMenu',
    'Order',
    'Bill',
    'KitchenBoard',
    'Branch',
    'DailyReport',
    'OrgSettings',
    'Staff',
    'PosDevice',
    'Billing',
  ],
  endpoints: (builder) => ({
    getHealth: builder.query<{ status: string }, undefined>({
      query: () => '/v1/health',
      providesTags: ['Health'],
    }),
  }),
});

export const { useGetHealthQuery } = baseApi;
