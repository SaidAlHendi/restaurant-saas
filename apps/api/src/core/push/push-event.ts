import { and, eq, isNull } from 'drizzle-orm';

import { pushSubscriptions } from '../db/schema/ordering';
import type { DrizzleTx } from '../db/with-org';
import type { OutboxService } from '../outbox/outbox.service';

/**
 * Outbox row that asks the worker to push "order ready". It is separate from the realtime event, so a
 * slow or failing push service never delays or repeats what the kitchen and cashier see.
 */
export const PUSH_ORDER_READY_EVENT = 'push.order_ready';

/** Call in the transaction that marks the order ready. Writes nothing when nobody is waiting. */
export async function enqueueOrderReadyPush(
  tx: DrizzleTx,
  outbox: OutboxService,
  order: { orgId: string; branchId: string; orderId: string },
): Promise<void> {
  const waiting = await tx
    .select({ id: pushSubscriptions.id })
    .from(pushSubscriptions)
    .where(and(eq(pushSubscriptions.orderId, order.orderId), isNull(pushSubscriptions.notifiedAt)))
    .limit(1);
  if (waiting.length === 0) {
    return;
  }
  await outbox.write(tx, {
    orgId: order.orgId,
    branchId: order.branchId,
    type: PUSH_ORDER_READY_EVENT,
    aggregateId: order.orderId,
    payload: { orderId: order.orderId },
  });
}
