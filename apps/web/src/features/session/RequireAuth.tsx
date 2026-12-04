import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation } from 'react-router-dom';

import { Spinner } from '@app/ui';

import { AccountBlockedNotice } from './AccountBlockedNotice.js';
import { useAccountBlocked } from './use-account-blocked.js';

import { useAppSelector } from '../../app/hooks.js';
import { selectAccessToken, selectBootstrapDone } from './session.selectors.js';

export function RequireAuth({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const location = useLocation();
  const bootstrapDone = useAppSelector(selectBootstrapDone);
  const accessToken = useAppSelector(selectAccessToken);
  const { blocked, logout, loggingOut } = useAccountBlocked();

  if (!bootstrapDone) {
    return (
      <div className="flex justify-center p-8">
        <Spinner label={t('common.loading')} />
      </div>
    );
  }

  if (blocked) {
    return <AccountBlockedNotice reason={blocked} isLoggingOut={loggingOut} onLogout={logout} />;
  }

  if (!accessToken) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  return children;
}
