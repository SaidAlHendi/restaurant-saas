import { and, asc, count, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { Injectable } from '@nestjs/common';

import { OPEN_ORDER_STATUSES } from './state-machine';
import { escapeLikePattern } from '../../lib/sql-like';
import type { DrizzleTx } from '../../core/db/with-org';
import {
  branchCounters,
  diningTables,
  orderEvents,
  orderItemModifiers,
  bills,
  orderItems,
  orders,
  payments,
} from '../../core/db/schema/ordering';
import type { OrderItemStatus, OrderStatus, OrderType, PaymentMethod } from '@app/shared';
import { COUNTED_ORDER_STATUSES } from '../reporting/daily-report.utils';

function firstRow<T>(rows: T[]): T {
  const row = rows[0];
  if (row === undefined) {
    throw new Error('Expected row');
  }
  return row;
}

export interface OrderListFilters {
  status?: OrderStatus;
  businessDate?: string;
  dateFrom?: string;
  dateTo?: string;
  type?: OrderType;
  paymentMethod?: PaymentMethod;
  activeOnly?: boolean;
  countedOnly?: boolean;
  unpaidOnly?: boolean;
  todayOnlyBusinessDate?: string;
  q?: string;
}

@Injectable()
export class OrderingRepository {
  async listTables(
    tx: DrizzleTx,
    branchId: string,
    window?: { limit: number; offset: number } | null,
  ) {
    const query = tx
      .select()
      .from(diningTables)
      .where(eq(diningTables.branchId, branchId))
      .orderBy(diningTables.label, diningTables.id)
      .$dynamic();
    return window ? query.limit(window.limit).offset(window.offset) : query;
  }

  async countTables(tx: DrizzleTx, branchId: string): Promise<number> {
    const [row] = await tx
      .select({ total: count() })
      .from(diningTables)
      .where(eq(diningTables.branchId, branchId));
    return row?.total ?? 0;
  }

  async findTableById(tx: DrizzleTx, branchId: string, tableId: string) {
    const rows = await tx
      .select()
      .from(diningTables)
      .where(and(eq(diningTables.id, tableId), eq(diningTables.branchId, branchId)))
      .limit(1);
    return rows[0];
  }

  async insertTable(tx: DrizzleTx, row: typeof diningTables.$inferInsert) {
    return firstRow(await tx.insert(diningTables).values(row).returning());
  }

  async updateTable(
    tx: DrizzleTx,
    branchId: string,
    tableId: string,
    patch: Partial<typeof diningTables.$inferInsert>,
  ) {
    const rows = await tx
      .update(diningTables)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(diningTables.id, tableId), eq(diningTables.branchId, branchId)))
      .returning();
    return rows[0];
  }

  async findActiveTableForBranch(tx: DrizzleTx, branchId: string, tableId: string) {
    const rows = await tx
      .select()
      .from(diningTables)
      .where(
        and(
          eq(diningTables.id, tableId),
          eq(diningTables.branchId, branchId),
          eq(diningTables.isActive, true),
        ),
      )
      .limit(1);
    return rows[0];
  }

  async findOrderByClientOrderId(tx: DrizzleTx, branchId: string, clientOrderId: string) {
    const rows = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.branchId, branchId), eq(orders.clientOrderId, clientOrderId)))
      .limit(1);
    return rows[0];
  }

  async nextOrderNumber(
    tx: DrizzleTx,
    branchId: string,
    businessDate: string,
    orgId: string,
  ): Promise<number> {
    const result = await tx.execute(sql`
      INSERT INTO branch_counters (branch_id, business_date, org_id, last_order_number)
      VALUES (${branchId}::uuid, ${businessDate}::date, ${orgId}::uuid, 1)
      ON CONFLICT (branch_id, business_date)
      DO UPDATE SET last_order_number = branch_counters.last_order_number + 1
      RETURNING last_order_number
    `);
    const row = result.rows[0] as { last_order_number: number } | undefined;
    if (!row) {
      throw new Error('Counter increment failed');
    }
    return row.last_order_number;
  }

  async insertOrder(tx: DrizzleTx, row: typeof orders.$inferInsert) {
    return firstRow(await tx.insert(orders).values(row).returning());
  }

  async insertOrderItem(tx: DrizzleTx, row: typeof orderItems.$inferInsert) {
    return firstRow(await tx.insert(orderItems).values(row).returning());
  }

  async insertOrderItemModifier(tx: DrizzleTx, row: typeof orderItemModifiers.$inferInsert) {
    return firstRow(await tx.insert(orderItemModifiers).values(row).returning());
  }

  async insertOrderEvent(tx: DrizzleTx, row: typeof orderEvents.$inferInsert) {
    return firstRow(await tx.insert(orderEvents).values(row).returning());
  }

  async findOrderById(tx: DrizzleTx, branchId: string, orderId: string) {
    const rows = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.branchId, branchId)))
      .limit(1);
    return rows[0];
  }

  async findOrderByIdForUpdate(tx: DrizzleTx, branchId: string, orderId: string) {
    const rows = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.branchId, branchId)))
      .limit(1)
      .for('update');
    return rows[0];
  }

  async listOrderItemsWithModifiers(tx: DrizzleTx, orderId: string) {
    const items = await tx
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, orderId))
      .orderBy(orderItems.createdAt, orderItems.id);
    const result = [];
    for (const item of items) {
      const modifiers = await tx
        .select()
        .from(orderItemModifiers)
        .where(eq(orderItemModifiers.orderItemId, item.id));
      result.push({ item, modifiers });
    }
    return result;
  }

  async countNonVoidedItems(tx: DrizzleTx, orderId: string): Promise<number> {
    const result = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(orderItems)
      .where(and(eq(orderItems.orderId, orderId), sql`${orderItems.status} <> 'voided'`));
    return result[0]?.count ?? 0;
  }

  /**
   * Open orders (draft/placed/preparing/ready) from business days before `before`, for the
   * "N older orders hidden" hint. Returns undefined when the list is not about open orders.
   */
  async countOlderOpenOrders(
    tx: DrizzleTx,
    branchId: string,
    opts: { status?: OrderStatus; activeOnly?: boolean; before: string },
  ): Promise<number | undefined> {
    if (opts.status !== undefined && !OPEN_ORDER_STATUSES.includes(opts.status)) {
      return undefined;
    }
    if (opts.status === undefined && opts.activeOnly !== true) {
      return undefined;
    }
    const rows = await tx
      .select({ c: count() })
      .from(orders)
      .where(
        and(
          eq(orders.branchId, branchId),
          opts.status !== undefined
            ? eq(orders.status, opts.status)
            : inArray(orders.status, [...OPEN_ORDER_STATUSES]),
          sql`${orders.businessDate} < ${opts.before}::date`,
        ),
      );
    return rows[0]?.c ?? 0;
  }

  private orderListConditions(branchId: string, opts: OrderListFilters) {
    const conditions = [eq(orders.branchId, branchId)];
    if (opts.activeOnly) {
      conditions.push(inArray(orders.status, [...OPEN_ORDER_STATUSES]));
    }
    if (opts.countedOnly || opts.unpaidOnly) {
      conditions.push(inArray(orders.status, [...COUNTED_ORDER_STATUSES]));
    }
    if (opts.unpaidOnly) {
      conditions.push(
        sql`${orders.totalMinor} > (
          SELECT COALESCE(SUM(p.amount_minor), 0) FROM payments p
          WHERE p.order_id = ${orders.id}
            AND p.status = 'captured'
        )`,
      );
    }
    if (opts.status) {
      conditions.push(eq(orders.status, opts.status));
    }
    if (opts.businessDate) {
      conditions.push(eq(orders.businessDate, opts.businessDate));
    }
    if (opts.dateFrom) {
      conditions.push(sql`${orders.businessDate} >= ${opts.dateFrom}::date`);
    }
    if (opts.dateTo) {
      conditions.push(sql`${orders.businessDate} <= ${opts.dateTo}::date`);
    }
    if (opts.type) {
      conditions.push(eq(orders.type, opts.type));
    }
    if (opts.paymentMethod) {
      const method = opts.paymentMethod;
      conditions.push(
        sql`EXISTS (
          SELECT 1 FROM payments p
          WHERE p.order_id = ${orders.id}
            AND p.status = 'captured'
            AND p.method = ${method}
        )`,
      );
    }
    if (opts.todayOnlyBusinessDate) {
      conditions.push(eq(orders.businessDate, opts.todayOnlyBusinessDate));
    }
    if (opts.q) {
      const q = opts.q;
      if (/^\d{1,9}$/.test(q)) {
        conditions.push(eq(orders.orderNumber, Number.parseInt(q, 10)));
      } else {
        const pattern = `%${escapeLikePattern(q)}%`;
        conditions.push(
          or(
            sql`${orders.customerName} ilike ${pattern} escape '\\'`,
            sql`${diningTables.label} ilike ${pattern} escape '\\'`,
          ) ?? sql`true`,
        );
      }
    }
    return and(...conditions);
  }

  async listOrders(
    tx: DrizzleTx,
    branchId: string,
    opts: OrderListFilters & { limit: number; offset: number },
  ) {
    return tx
      .select({
        order: orders,
        tableLabel: diningTables.label,
      })
      .from(orders)
      .leftJoin(diningTables, eq(orders.tableId, diningTables.id))
      .where(this.orderListConditions(branchId, opts))
      .orderBy(desc(orders.createdAt), desc(orders.id))
      .limit(opts.limit)
      .offset(opts.offset);
  }

  async countListedOrders(tx: DrizzleTx, branchId: string, opts: OrderListFilters) {
    const rows = await tx
      .select({ c: count() })
      .from(orders)
      .leftJoin(diningTables, eq(orders.tableId, diningTables.id))
      .where(this.orderListConditions(branchId, opts));
    return rows[0]?.c ?? 0;
  }

  async capturedPaymentMethodsForOrders(
    tx: DrizzleTx,
    orderIds: string[],
  ): Promise<Map<string, PaymentMethod[]>> {
    const map = new Map<string, PaymentMethod[]>();
    if (orderIds.length === 0) {
      return map;
    }
    const result = await tx
      .select({
        orderId: payments.orderId,
        method: payments.method,
      })
      .from(payments)
      .where(and(inArray(payments.orderId, orderIds), eq(payments.status, 'captured')))
      .groupBy(payments.orderId, payments.method)
      .orderBy(payments.orderId, payments.method);
    for (const row of result) {
      const list = map.get(row.orderId) ?? [];
      list.push(row.method);
      map.set(row.orderId, list);
    }
    return map;
  }

  async countItemsForOrders(tx: DrizzleTx, orderIds: string[]): Promise<Map<string, number>> {
    const map = new Map<string, number>();
    if (orderIds.length === 0) {
      return map;
    }
    const result = await tx
      .select({
        orderId: orderItems.orderId,
        count: sql<number>`count(*)::int`,
      })
      .from(orderItems)
      .where(inArray(orderItems.orderId, orderIds))
      .groupBy(orderItems.orderId);
    for (const row of result) {
      map.set(row.orderId, row.count);
    }
    return map;
  }

  async updateOrderStatus(
    tx: DrizzleTx,
    orderId: string,
    fromStatus: OrderStatus,
    expectedVersion: number,
    patch: Partial<typeof orders.$inferInsert>,
  ) {
    const rows = await tx
      .update(orders)
      .set({ ...patch, version: expectedVersion + 1, updatedAt: new Date() })
      .where(
        and(
          eq(orders.id, orderId),
          eq(orders.status, fromStatus),
          eq(orders.version, expectedVersion),
        ),
      )
      .returning();
    return rows[0];
  }

  async updateOrderTotals(
    tx: DrizzleTx,
    orderId: string,
    expectedVersion: number,
    totals: {
      subtotalMinor: number;
      discountMinor: number;
      taxMinor: number;
      totalMinor: number;
    },
    paymentStatus?: typeof orders.$inferSelect.paymentStatus,
  ) {
    const rows = await tx
      .update(orders)
      .set({
        subtotalMinor: totals.subtotalMinor,
        discountMinor: totals.discountMinor,
        taxMinor: totals.taxMinor,
        totalMinor: totals.totalMinor,
        ...(paymentStatus !== undefined ? { paymentStatus } : {}),
        version: expectedVersion + 1,
        updatedAt: new Date(),
      })
      .where(and(eq(orders.id, orderId), eq(orders.version, expectedVersion)))
      .returning();
    return rows[0];
  }

  async findPaymentByClientPaymentId(tx: DrizzleTx, orderId: string, clientPaymentId: string) {
    const rows = await tx
      .select()
      .from(payments)
      .where(and(eq(payments.orderId, orderId), eq(payments.clientPaymentId, clientPaymentId)))
      .limit(1);
    return rows[0];
  }

  async insertPayment(tx: DrizzleTx, row: typeof payments.$inferInsert) {
    return firstRow(await tx.insert(payments).values(row).returning());
  }

  async sumCapturedMinorForOrder(tx: DrizzleTx, orderId: string): Promise<number> {
    const result = await tx
      .select({
        total: sql<bigint>`coalesce(sum(${payments.amountMinor}), 0)::bigint`,
      })
      .from(payments)
      .where(and(eq(payments.orderId, orderId), eq(payments.status, 'captured')));
    const row = result[0];
    if (row === undefined) {
      return 0;
    }
    return Number(row.total);
  }

  async sumCapturedMinorByOrderIds(
    tx: DrizzleTx,
    orderIds: string[],
  ): Promise<Map<string, number>> {
    const map = new Map<string, number>();
    if (orderIds.length === 0) {
      return map;
    }
    const result = await tx
      .select({
        orderId: payments.orderId,
        total: sql<bigint>`sum(${payments.amountMinor})::bigint`,
      })
      .from(payments)
      .where(and(inArray(payments.orderId, orderIds), eq(payments.status, 'captured')))
      .groupBy(payments.orderId);
    for (const row of result) {
      map.set(row.orderId, Number(row.total));
    }
    return map;
  }

  async listCapturedPaymentsForOrder(tx: DrizzleTx, orderId: string) {
    return tx
      .select()
      .from(payments)
      .where(and(eq(payments.orderId, orderId), eq(payments.status, 'captured')))
      .orderBy(payments.createdAt, payments.id);
  }

  async hasCapturedPayments(tx: DrizzleTx, orderId: string): Promise<boolean> {
    const result = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(payments)
      .where(and(eq(payments.orderId, orderId), eq(payments.status, 'captured')));
    return (result[0]?.count ?? 0) > 0;
  }

  async updateOrderPaymentStatus(
    tx: DrizzleTx,
    orderId: string,
    expectedVersion: number,
    paymentStatus: typeof orders.$inferSelect.paymentStatus,
  ) {
    const rows = await tx
      .update(orders)
      .set({
        paymentStatus,
        version: expectedVersion + 1,
        updatedAt: new Date(),
      })
      .where(and(eq(orders.id, orderId), eq(orders.version, expectedVersion)))
      .returning();
    return rows[0];
  }

  async updateOrderPaymentStatusAndPlaceFromDraft(
    tx: DrizzleTx,
    orderId: string,
    expectedVersion: number,
    paymentStatus: typeof orders.$inferSelect.paymentStatus,
    placedAt: Date,
  ) {
    const rows = await tx
      .update(orders)
      .set({
        paymentStatus,
        status: 'placed',
        placedAt,
        version: expectedVersion + 1,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(orders.id, orderId),
          eq(orders.version, expectedVersion),
          eq(orders.status, 'draft'),
        ),
      )
      .returning();
    return rows[0];
  }

  async syncItemStatusesForOrder(
    tx: DrizzleTx,
    orderId: string,
    target: 'preparing' | 'ready',
    fromStatuses: Array<'pending' | 'preparing' | 'ready'>,
  ) {
    await tx
      .update(orderItems)
      .set({ status: target })
      .where(and(eq(orderItems.orderId, orderId), inArray(orderItems.status, fromStatuses)));
  }

  /** Whole-order Ready: marks every open item ready; returns the items it changed. */
  async markOpenItemsReady(tx: DrizzleTx, orderId: string) {
    const open = await tx
      .select({ id: orderItems.id, status: orderItems.status })
      .from(orderItems)
      .where(
        and(eq(orderItems.orderId, orderId), inArray(orderItems.status, ['pending', 'preparing'])),
      );
    if (open.length > 0) {
      await tx
        .update(orderItems)
        .set({ status: 'ready' })
        .where(
          and(
            eq(orderItems.orderId, orderId),
            inArray(
              orderItems.id,
              open.map((item) => item.id),
            ),
          ),
        );
    }
    return open.map((item) => ({ id: item.id, from: item.status as 'pending' | 'preparing' }));
  }

  /** Undo of Ready: the listed items are being cooked again. */
  async restoreItemsToPreparing(tx: DrizzleTx, orderId: string, itemIds: string[]) {
    if (itemIds.length === 0) {
      return;
    }
    await tx
      .update(orderItems)
      .set({ status: 'preparing' })
      .where(
        and(
          eq(orderItems.orderId, orderId),
          inArray(orderItems.id, itemIds),
          eq(orderItems.status, 'ready'),
        ),
      );
  }

  async findBillStatus(tx: DrizzleTx, billId: string): Promise<'open' | 'closed' | undefined> {
    const rows = await tx
      .select({ status: bills.status })
      .from(bills)
      .where(eq(bills.id, billId))
      .limit(1);
    return rows[0]?.status;
  }

  /** Moves additions that waited for payment to the kitchen; returns the released item ids. */
  async releaseHeldItems(
    tx: DrizzleTx,
    orderId: string,
    target: 'pending' | 'preparing',
  ): Promise<string[]> {
    const rows = await tx
      .update(orderItems)
      .set({ status: target })
      .where(and(eq(orderItems.orderId, orderId), eq(orderItems.status, 'awaiting_payment')))
      .returning({ id: orderItems.id });
    return rows.map((row) => row.id);
  }

  async findOrderItem(tx: DrizzleTx, orderId: string, itemId: string) {
    const rows = await tx
      .select()
      .from(orderItems)
      .where(and(eq(orderItems.id, itemId), eq(orderItems.orderId, orderId)))
      .limit(1);
    return rows[0];
  }

  async voidOrderItem(
    tx: DrizzleTx,
    itemId: string,
    voidedBy: string,
    reason: string,
    voidedAt: Date,
  ) {
    const rows = await tx
      .update(orderItems)
      .set({
        status: 'voided',
        voidedAt,
        voidReason: reason,
        voidedBy,
      })
      .where(eq(orderItems.id, itemId))
      .returning();
    return rows[0];
  }

  async listOrderEvents(tx: DrizzleTx, orderId: string) {
    return tx
      .select()
      .from(orderEvents)
      .where(eq(orderEvents.orderId, orderId))
      .orderBy(orderEvents.createdAt, orderEvents.id);
  }

  /**
   * Open kitchen tickets, oldest first. Orders still to cook (placed/preparing) always come first;
   * `ready` orders only fill the remaining slots, newest first, because unpaid ready orders can
   * pile up and must never push new tickets off the board.
   */
  async listKitchenBoardOrders(tx: DrizzleTx, branchId: string, limit: number) {
    const toCook = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.branchId, branchId), inArray(orders.status, ['placed', 'preparing'])))
      .orderBy(asc(orders.placedAt), asc(orders.id))
      .limit(limit);
    const readyLimit = limit - toCook.length;
    if (readyLimit <= 0) {
      return toCook;
    }
    const ready = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.branchId, branchId), eq(orders.status, 'ready')))
      .orderBy(desc(orders.placedAt), desc(orders.id))
      .limit(readyLimit);
    return [...toCook, ...ready].sort(
      (a, b) =>
        (a.placedAt?.getTime() ?? 0) - (b.placedAt?.getTime() ?? 0) || a.id.localeCompare(b.id),
    );
  }

  /** Round (1, 2, ...) of each order on its table bill, in the same order the bill shows them. */
  async listBillRounds(tx: DrizzleTx, billIds: string[]): Promise<Map<string, number>> {
    const rounds = new Map<string, number>();
    if (billIds.length === 0) {
      return rounds;
    }
    const rows = await tx
      .select({ id: orders.id, billId: orders.billId })
      .from(orders)
      .where(inArray(orders.billId, billIds))
      .orderBy(asc(orders.createdAt), asc(orders.id));
    const counters = new Map<string, number>();
    for (const row of rows) {
      if (row.billId === null) continue;
      const next = (counters.get(row.billId) ?? 0) + 1;
      counters.set(row.billId, next);
      rounds.set(row.id, next);
    }
    return rounds;
  }

  async listOrderItemsForOrderIds(tx: DrizzleTx, orderIds: string[]) {
    if (orderIds.length === 0) {
      return [];
    }
    return tx
      .select()
      .from(orderItems)
      .where(inArray(orderItems.orderId, orderIds))
      .orderBy(orderItems.createdAt, orderItems.id);
  }

  async listOrderItemModifiersForItemIds(tx: DrizzleTx, itemIds: string[]) {
    if (itemIds.length === 0) {
      return [];
    }
    return tx
      .select()
      .from(orderItemModifiers)
      .where(inArray(orderItemModifiers.orderItemId, itemIds))
      .orderBy(orderItemModifiers.id);
  }

  async listTableLabelsForBranch(tx: DrizzleTx, branchId: string, tableIds: string[]) {
    if (tableIds.length === 0) {
      return [];
    }
    return tx
      .select({ id: diningTables.id, label: diningTables.label })
      .from(diningTables)
      .where(and(eq(diningTables.branchId, branchId), inArray(diningTables.id, tableIds)));
  }

  async updateOrderItemStatus(
    tx: DrizzleTx,
    orderId: string,
    itemId: string,
    status: OrderItemStatus,
  ) {
    const rows = await tx
      .update(orderItems)
      .set({ status })
      .where(and(eq(orderItems.id, itemId), eq(orderItems.orderId, orderId)))
      .returning();
    return rows[0];
  }

  async bumpOrderVersion(tx: DrizzleTx, orderId: string, expectedVersion: number) {
    const rows = await tx
      .update(orders)
      .set({ version: expectedVersion + 1, updatedAt: new Date() })
      .where(and(eq(orders.id, orderId), eq(orders.version, expectedVersion)))
      .returning();
    return rows[0];
  }

  async getCounterValue(tx: DrizzleTx, branchId: string, businessDate: string) {
    const rows = await tx
      .select()
      .from(branchCounters)
      .where(
        and(eq(branchCounters.branchId, branchId), eq(branchCounters.businessDate, businessDate)),
      )
      .limit(1);
    return rows[0];
  }
}
