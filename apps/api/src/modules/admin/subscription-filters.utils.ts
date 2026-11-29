import { and, eq, gt, gte, inArray, isNotNull, or, type SQL } from 'drizzle-orm';

import { subscriptions } from '../../core/db/schema/billing';

const CHURN_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * "Paying subscriptions" on the admin overview: active or past due. Manual grants (no provider)
 * count only while paid and unexpired. The overview and the list filter share this, so they match.
 */
export const liveSubscription = (now: Date): SQL | undefined =>
  and(
    inArray(subscriptions.status, ['active', 'past_due']),
    or(
      isNotNull(subscriptions.provider),
      and(eq(subscriptions.manualPaid, true), gt(subscriptions.currentPeriodEnd, now)),
    ),
  );

/** Churn on the admin overview: canceled within the last 30 days. */
export const churnedSubscription = (now: Date): SQL | undefined =>
  and(
    eq(subscriptions.status, 'canceled'),
    gte(subscriptions.canceledAt, new Date(now.getTime() - CHURN_WINDOW_MS)),
  );
