import { Button, EmptyState } from '@app/ui';

/**
 * Last-resort screen when the app crashes while rendering. Plain English on purpose: it must not
 * depend on i18n, the store or anything else that may be what broke.
 */
export function AppCrashFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <EmptyState
        role="alert"
        title="Something went wrong"
        description="The app hit an unexpected error. Reload the page to continue."
        action={
          <Button
            onClick={() => {
              window.location.reload();
            }}
          >
            Reload
          </Button>
        }
      />
    </div>
  );
}
