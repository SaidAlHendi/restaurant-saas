import '@fontsource-variable/cairo';
import '@app/ui/globals.css';

import * as Sentry from '@sentry/react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { RouterProvider } from 'react-router-dom';

import { AppCrashFallback } from './app/AppCrashFallback.js';
import { AppProviders } from './app/AppProviders.js';
import { store } from './app/store.js';
import { router } from './app/router.js';
import { SessionBootstrap } from './features/session/SessionBootstrap.js';
import { initI18n } from './lib/i18n.js';
import { bindSentryToStore, initSentry } from './lib/sentry.js';

if (initSentry()) {
  bindSentryToStore(store);
}

void initI18n().then(() => {
  const root = document.getElementById('root');
  if (!root) {
    throw new Error('Root element not found');
  }
  createRoot(root).render(
    <StrictMode>
      <Sentry.ErrorBoundary fallback={<AppCrashFallback />}>
      <Provider store={store}>
        <SessionBootstrap>
          <AppProviders>
            <RouterProvider router={router} />
          </AppProviders>
        </SessionBootstrap>
      </Provider>
      </Sentry.ErrorBoundary>
    </StrictMode>,
  );
});
