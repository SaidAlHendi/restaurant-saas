import { Navigate } from 'react-router-dom';

import { Button, Panel } from '@app/ui';

import { useSentryTestPage } from './use-sentry-test-page.js';

function Crash(): never {
  throw new Error('Sentry test error from the admin app (frontend)');
}

/**
 * Hidden page at /debug/sentry (no link in the menu), for super admins only. Staging check that
 * both the browser and the API send errors to Sentry. English only on purpose: it is a dev tool.
 */
export default function SentryTestPage() {
  const vm = useSentryTestPage();

  if (!vm.allowed) {
    return <Navigate to="/dashboard" replace />;
  }
  if (vm.crash) {
    return <Crash />;
  }

  return (
    <div className="flex flex-col gap-4 p-6">
      <h1 className="text-2xl font-semibold">Sentry test</h1>
      <Panel className="items-start gap-3">
        <p className="text-sm text-muted-foreground">
          Throws an error in the browser. The crash screen shows and the error reaches Sentry.
        </p>
        <Button variant="outline" onClick={vm.throwFrontendError}>
          Throw a frontend error
        </Button>
      </Panel>
      <Panel className="items-start gap-3">
        <p className="text-sm text-muted-foreground">
          Calls POST /v1/admin/debug/sentry-test, which throws on the API.
        </p>
        <Button variant="outline" disabled={vm.isLoading} onClick={vm.triggerApiError}>
          Trigger an API error
        </Button>
        {vm.apiDone ? (
          <p role="status" className="text-sm">
            Request sent (the API answers 500).
          </p>
        ) : null}
      </Panel>
    </div>
  );
}
