import * as Sentry from '@sentry/nestjs';
import type { ErrorEvent } from '@sentry/nestjs';

/** Public-link tokens that appear in URL paths. They act like passwords, so never send them. */
const PATH_TOKEN_RE = /\/(orders|display|tables)\/[^/?#]+/g;

const SECRET_HEADERS = new Set(['authorization', 'cookie', 'set-cookie']);

/** Removes everything a request could carry that is private: body, cookies, auth headers, tokens. */
export function scrubEvent<T extends ErrorEvent>(event: T): T {
  const request = event.request;
  if (request) {
    delete request.data;
    delete request.cookies;
    delete request.query_string;
    if (request.headers) {
      request.headers = Object.fromEntries(
        Object.entries(request.headers).filter(([name]) => !SECRET_HEADERS.has(name.toLowerCase())),
      );
    }
    if (typeof request.url === 'string') {
      request.url = request.url.replace(PATH_TOKEN_RE, '/$1/[token]');
    }
  }
  return event;
}

/**
 * Starts Sentry only when a DSN is given; without one nothing is initialised and every capture
 * call below is a no-op. Returns whether Sentry was started.
 */
export function initSentry(source: NodeJS.ProcessEnv): boolean {
  const dsn = source['SENTRY_DSN']?.trim();
  if (!dsn) {
    return false;
  }
  const rate = Number(source['SENTRY_TRACES_SAMPLE_RATE']);
  Sentry.init({
    dsn,
    environment: source['SENTRY_ENVIRONMENT']?.trim() || 'development',
    release: source['SENTRY_RELEASE']?.trim() || undefined,
    tracesSampleRate: Number.isFinite(rate) && rate >= 0 && rate <= 1 ? rate : 0,
    // SDK v11 replaced `sendDefaultPii` with `dataCollection`; these are the strict equivalents.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: { deny: [...SECRET_HEADERS] },
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
    },
    beforeSend: scrubEvent,
  });
  return true;
}

/** Tags the current request's scope with who and where, so an error can be traced to a tenant. */
export function tagRequestScope(tags: { orgId?: string; branchId?: string; route?: string }): void {
  const scope = Sentry.getIsolationScope();
  for (const [key, value] of Object.entries(tags)) {
    if (value) {
      scope.setTag(key, value);
    }
  }
}

/** Reports an unexpected failure of a background job or socket handler, tagged with its name. */
export function captureJobError(
  error: unknown,
  job: string,
  extra: Record<string, unknown> = {},
): void {
  Sentry.withScope((scope) => {
    scope.setTag('job', job);
    scope.setExtras(extra);
    Sentry.captureException(error);
  });
}

export { Sentry };
