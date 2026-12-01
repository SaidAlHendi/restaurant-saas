import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';

import { pushSubscriptions } from '../db/schema/ordering';
import { WORKER_DRIZZLE, type WorkerDrizzleDb } from '../db/worker-db.module';

import type { PushOrder } from './push-message';

export type PendingSubscription = {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  locale: 'ar' | 'en';
};

/** Worker-role access. Each write is its own transaction, so a later failure keeps it. */
@Injectable()
export class PushRepository {
  constructor(@Inject(WORKER_DRIZZLE) private readonly db: WorkerDrizzleDb) {}

  async findOrder(
    orgId: string,
    orderId: string,
  ): Promise<(PushOrder & { status: string }) | null> {
    const result = await this.db.execute(sql`
      SELECT status, public_token, order_number, pager_number
      FROM public.push_order_context(${orgId}::uuid, ${orderId}::uuid)
    `);
    const row = result.rows[0] as
      | {
          status: string;
          public_token: string | null;
          order_number: number;
          pager_number: number | null;
        }
      | undefined;
    if (!row?.public_token) {
      return null;
    }
    return {
      status: row.status,
      publicToken: row.public_token,
      orderNumber: row.order_number,
      pagerNumber: row.pager_number,
    };
  }

  listPending(orgId: string, orderId: string): Promise<PendingSubscription[]> {
    return this.db
      .select({
        id: pushSubscriptions.id,
        endpoint: pushSubscriptions.endpoint,
        p256dh: pushSubscriptions.p256dh,
        auth: pushSubscriptions.auth,
        locale: pushSubscriptions.locale,
      })
      .from(pushSubscriptions)
      .where(
        and(
          eq(pushSubscriptions.orgId, orgId),
          eq(pushSubscriptions.orderId, orderId),
          isNull(pushSubscriptions.notifiedAt),
        ),
      );
  }

  async markNotified(id: string): Promise<void> {
    await this.db
      .update(pushSubscriptions)
      .set({ notifiedAt: new Date() })
      .where(eq(pushSubscriptions.id, id));
  }

  async remove(id: string): Promise<void> {
    await this.db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, id));
  }

  /** Subscriptions of orders finished more than a day ago. */
  async purgeFinished(): Promise<number> {
    const result = await this.db.execute(sql`SELECT public.push_purge_finished() AS removed`);
    return (result.rows[0] as { removed: number } | undefined)?.removed ?? 0;
  }
}
