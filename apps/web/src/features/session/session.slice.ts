import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { MeResponse } from '@app/shared';

import { pickCurrentBranchId, readStoredBranchId } from './session-branch-preference.js';

export type SessionUser = MeResponse['user'];
export type SessionOrg = MeResponse['org'];
export type SessionRole = MeResponse['role'];
export type SessionBranch = MeResponse['branches'][number];
export type SessionOrgOption = MeResponse['orgs'][number];
export type SessionEntitlements = MeResponse['entitlements'];

export type SessionState = {
  accessToken: string | null;
  bootstrapDone: boolean;
  user: SessionUser | null;
  org: SessionOrg | null;
  role: SessionRole | null;
  permissions: string[];
  branches: SessionBranch[];
  /** Member can work in every branch (not limited to a chosen few). */
  allBranches: boolean;
  orgs: SessionOrgOption[];
  entitlements: SessionEntitlements | null;
  currentBranchId: string | null;
  /** Set when the API says the restaurant is suspended or cancelled; shows a full-page notice. */
  accountBlocked: 'suspended' | 'cancelled' | null;
};

type HydrateFromMeMeta = {
  storedBranchId: string | null;
};

const initialState: SessionState = {
  accessToken: null,
  bootstrapDone: false,
  user: null,
  org: null,
  role: null,
  permissions: [],
  branches: [],
  allBranches: false,
  orgs: [],
  entitlements: null,
  currentBranchId: null,
  accountBlocked: null,
};

const sessionSlice = createSlice({
  name: 'session',
  initialState,
  reducers: {
    setAccessToken(state, action: PayloadAction<string | null>) {
      state.accessToken = action.payload;
    },
    setBootstrapDone(state, action: PayloadAction<boolean>) {
      state.bootstrapDone = action.payload;
    },
    hydrateFromMe: {
      prepare(me: MeResponse) {
        return {
          payload: me,
          meta: {
            storedBranchId: readStoredBranchId(me.org.id),
          } satisfies HydrateFromMeMeta,
        };
      },
      reducer(state, action: PayloadAction<MeResponse, string, HydrateFromMeMeta>) {
        const me = action.payload;
        state.accountBlocked = null;
        state.user = me.user;
        state.org = me.org;
        state.role = me.role;
        state.permissions = me.permissions;
        state.branches = me.branches;
        state.allBranches = me.allBranches;
        state.orgs = me.orgs;
        state.entitlements = me.entitlements;
        state.currentBranchId = pickCurrentBranchId({
          meCurrentBranchId: me.currentBranchId,
          branches: me.branches,
          previousBranchId: state.currentBranchId,
          storedBranchId: action.meta.storedBranchId,
        });
      },
    },
    /** Fresher entitlements (e.g. from GET /v1/billing after a plan change). */
    setEntitlements(state, action: PayloadAction<SessionEntitlements>) {
      state.entitlements = action.payload;
    },
    setCurrentBranchId(state, action: PayloadAction<string | null>) {
      state.currentBranchId = action.payload;
    },
    setAccountBlocked(state, action: PayloadAction<'suspended' | 'cancelled'>) {
      state.accountBlocked = action.payload;
    },
    clearAccountBlocked(state) {
      state.accountBlocked = null;
    },
    /** Signs out locally. A suspended notice stays up until the user dismisses it or signs in again. */
    clearSession(state) {
      return { ...initialState, bootstrapDone: true, accountBlocked: state.accountBlocked };
    },
  },
});

export const {
  setAccessToken,
  setBootstrapDone,
  hydrateFromMe,
  setEntitlements,
  setCurrentBranchId,
  setAccountBlocked,
  clearAccountBlocked,
  clearSession,
} = sessionSlice.actions;

export const sessionReducer = sessionSlice.reducer;
