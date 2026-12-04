import type { FeatureKey, PermissionKey } from '@app/shared';

import type { RootState } from '../../app/store.js';
import { isPlanGateEnabled } from '../../lib/plan-gate.js';

export const selectAccessToken = (state: RootState) => state.session.accessToken;
export const selectBootstrapDone = (state: RootState) => state.session.bootstrapDone;
export const selectAccountBlocked = (state: RootState) => state.session.accountBlocked;
export const selectSessionUser = (state: RootState) => state.session.user;
export const selectSessionOrg = (state: RootState) => state.session.org;
export const selectSessionRole = (state: RootState) => state.session.role;
export const selectSessionBranches = (state: RootState) => state.session.branches;
export const selectAllBranchesScope = (state: RootState) => state.session.allBranches;
export const selectSessionOrgs = (state: RootState) => state.session.orgs;
export const selectCurrentBranchId = (state: RootState) => state.session.currentBranchId;
/** Order types the current branch offers; a missing flag counts as offered. */
const currentBranch = (state: RootState) =>
  state.session.branches.find((b) => b.id === state.session.currentBranchId);
export const selectSupportsDineIn = (state: RootState): boolean =>
  currentBranch(state)?.supportsDineIn ?? true;
export const selectSupportsTakeaway = (state: RootState): boolean =>
  currentBranch(state)?.supportsTakeaway ?? true;
export const selectPermissions = (state: RootState) => state.session.permissions;

export const selectIsAuthenticated = (state: RootState) =>
  state.session.accessToken !== null && state.session.user !== null;

export const selectCan =
  (permission: PermissionKey) =>
  (state: RootState): boolean =>
    state.session.permissions.includes(permission);

export const selectEntitlements = (state: RootState) => state.session.entitlements;

/**
 * Plan feature check for the UI. Before /me has loaded there are no entitlements yet, so nothing is
 * locked; the API still enforces the plan.
 */
export const selectHasFeature =
  (feature: FeatureKey) =>
  (state: RootState): boolean =>
    !isPlanGateEnabled() ||
    state.session.entitlements === null ||
    state.session.entitlements.features.includes(feature);
