import { useCallback } from 'react';

import { baseApi } from '../../app/api/base-api.js';
import { useAppDispatch, useAppSelector } from '../../app/hooks.js';
import { useLogoutMutation } from '../auth/auth.api.js';
import { selectAccountBlocked } from './session.selectors.js';
import { clearAccountBlocked, clearSession } from './session.slice.js';

/** Whether the restaurant is suspended or cancelled, and a sign-out that works even then. */
export function useAccountBlocked() {
  const dispatch = useAppDispatch();
  const blocked = useAppSelector(selectAccountBlocked);
  const [logoutRequest, { isLoading: loggingOut }] = useLogoutMutation();
  const logout = useCallback(() => {
    void logoutRequest(undefined)
      .unwrap()
      .catch(() => undefined) // Sign out locally even if the server refuses a blocked account.
      .finally(() => {
        dispatch(clearSession());
        dispatch(clearAccountBlocked());
        dispatch(baseApi.util.resetApiState());
      });
  }, [dispatch, logoutRequest]);
  return { blocked, logout, loggingOut };
}
