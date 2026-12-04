import { and, asc, eq, ne, sql } from 'drizzle-orm';
import { Inject, Injectable } from '@nestjs/common';

import type { LocalizedText } from '@app/shared';

import { DRIZZLE, type DrizzleDb } from '../../core/db/db.module';
import { orderItems, orders } from '../../core/db/schema/ordering';
import { branches } from '../../core/db/schema/tenancy';
import type { DrizzleTx } from '../../core/db/with-org';

export type PublicResolveOrderRow = {
  org_id: string;
  order_id: string;
  org_status: string;
};

@Injectable()
export class PublicOrderRepository {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDb) {}

  async resolveOrder(token: string): Promise<PublicResolveOrderRow | undefined> {
    const result = await this.db.execute(
      sql`SELECT org_id, order_id, org_status FROM public.public_resolve_order(${token})`,
    );
    return result.rows[0] as PublicResolveOrderRow | undefined;
  }

  async findOrder(tx: DrizzleTx, orgId: string, orderId: string) {
    const rows = await tx
      .select({
        status: orders.status,
        orderNumber: orders.orderNumber,
        pagerNumber: orders.pagerNumber,
        completedAt: orders.completedAt,
        cancelledAt: orders.cancelledAt,
        updatedAt: orders.updatedAt,
        branchName: branches.name,
      })
      .from(orders)
      .innerJoin(branches, and(eq(branches.id, orders.branchId), eq(branches.orgId, orders.orgId)))
      .where(and(eq(orders.orgId, orgId), eq(orders.id, orderId)))
      .limit(1);
    return rows[0];
  }

  /** Name and quantity only: nothing else about a line may leave through the public link. */
  async listItems(
    tx: DrizzleTx,
    orgId: string,
    orderId: string,
  ): Promise<Array<{ name: LocalizedText; quantity: number }>> {
    const rows = await tx
      .select({ name: orderItems.productNameSnapshot, quantity: orderItems.quantity })
      .from(orderItems)
      .where(
        and(
          eq(orderItems.orgId, orgId),
          eq(orderItems.orderId, orderId),
          ne(orderItems.status, 'voided'),
        ),
      )
      .orderBy(asc(orderItems.id));
    return rows.map((row) => ({ name: row.name as LocalizedText, quantity: row.quantity }));
  }
}
