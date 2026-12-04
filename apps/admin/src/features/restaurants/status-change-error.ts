import { parseApiError } from '../../lib/api-error.js';

/** Locale key (under `restaurants.`) that explains a failed status change. */
export function statusChangeErrorKey(error: unknown): string {
  const { status, code } = parseApiError(error);
  if (status === 403) return 'statusErrorForbidden';
  if (status === 404) return 'statusErrorNotFound';
  if (status === 422 || code === 'ADMIN_ORG_STATUS_LOCKED') return 'statusErrorLocked';
  if (status === 409) return 'statusErrorUnchanged';
  if (status === 400) return 'statusErrorReason';
  return 'statusChangeError';
}
