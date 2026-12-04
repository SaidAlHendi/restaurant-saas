import { BanIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Button, EmptyState } from '@app/ui';

/** Full-page notice for a restaurant that platform admins suspended or cancelled. */
export function AccountBlockedNotice({
  reason,
  onLogout,
  isLoggingOut,
}: {
  reason: 'suspended' | 'cancelled';
  onLogout: () => void;
  isLoggingOut: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-svh items-center justify-center p-6" role="alert">
      <EmptyState
        className="w-full max-w-md bg-card"
        icon={<BanIcon aria-hidden />}
        title={t(`accountBlocked.${reason}.title`)}
        description={t(`accountBlocked.${reason}.body`)}
        action={
          <Button variant="outline" isLoading={isLoggingOut} onClick={onLogout}>
            {t('auth.logout')}
          </Button>
        }
      />
    </div>
  );
}
