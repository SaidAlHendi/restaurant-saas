import { AppCrashFallback } from './AppCrashFallback.js';
import { useReportRouteError } from './use-report-route-error.js';

export function RouteErrorFallback() {
  useReportRouteError();
  return <AppCrashFallback />;
}
