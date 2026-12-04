import * as Sentry from '@sentry/react';
import { useEffect } from 'react';
import { useRouteError } from 'react-router-dom';

/** React Router catches render errors before Sentry's boundary does, so report them from here. */
export function useReportRouteError(): void {
  const error = useRouteError();
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);
}
