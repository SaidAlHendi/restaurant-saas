import type { FetchBaseQueryError } from '@reduxjs/toolkit/query';

export type ParsedApiError = { status: number | null; code: string | null };

/** Reads the HTTP status and the API error code from an RTK Query error. */
export function parseApiError(error: unknown): ParsedApiError {
  if (!error || typeof error !== 'object' || !('status' in error)) {
    return { status: null, code: null };
  }
  const { status, data } = error as FetchBaseQueryError;
  const nested = (data ?? {}) as { error?: { code?: unknown } };
  return {
    status: typeof status === 'number' ? status : null,
    code: typeof nested.error?.code === 'string' ? nested.error.code : null,
  };
}
