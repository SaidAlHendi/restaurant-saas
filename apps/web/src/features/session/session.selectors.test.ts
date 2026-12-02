import { afterEach, describe, expect, it, vi } from 'vitest';

import type { RootState } from '../../app/store.js';
import { cartSlice } from '../cart/cart.slice.js';

import { selectCan, selectHasFeature, selectIsAuthenticated } from './session.selectors.js';
import { testMeEntitlements } from './test-me-entitlements.js';

function stateWith(permissions: string[], accessToken: string | null, hasUser: boolean): RootState {
  return {
    cart: cartSlice.getInitialState(),
    session: {
      accessToken,
      bootstrapDone: true,
      user: hasUser
        ? {
            id: '01932a1a-7b3e-7000-8000-000000000001',
            email: 'a@b.com',
            name: 'A',
            locale: 'en',
          }
        : null,
      org: null,
      role: null,
      permissions,
      branches: [],
      allBranches: true,
      orgs: [],
      entitlements: null,
      currentBranchId: null,
      accountBlocked: null,
    },
    api: {} as RootState['api'],
  };
}

describe('session selectors', () => {
  it('selectIsAuthenticated requires token and user', () => {
    expect(selectIsAuthenticated(stateWith([], 'tok', true))).toBe(true);
    expect(selectIsAuthenticated(stateWith([], null, true))).toBe(false);
    expect(selectIsAuthenticated(stateWith([], 'tok', false))).toBe(false);
  });

  it('selectCan checks permission keys', () => {
    const state = stateWith(['branches.read'], 'tok', true);
    expect(selectCan('branches.read')(state)).toBe(true);
    expect(selectCan('branches.manage')(state)).toBe(false);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('selectHasFeature never locks anything outside staging and production', () => {
    vi.stubEnv('MODE', 'development');
    const state = stateWith([], 'tok', true);
    const withPlan: RootState = {
      ...state,
      session: { ...state.session, entitlements: testMeEntitlements },
    };
    expect(selectHasFeature('kds.access')(withPlan)).toBe(true);
  });

  it('selectHasFeature locks nothing before entitlements load, then follows the plan', () => {
    vi.stubEnv('MODE', 'production');
    const state = stateWith([], 'tok', true);
    expect(selectHasFeature('kds.access')(state)).toBe(true);

    const withPlan: RootState = {
      ...state,
      session: { ...state.session, entitlements: testMeEntitlements },
    };
    expect(selectHasFeature('pos.access')(withPlan)).toBe(true);
    expect(selectHasFeature('kds.access')(withPlan)).toBe(false);
  });
});
