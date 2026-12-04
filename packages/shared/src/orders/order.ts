import { z } from 'zod';

import { businessDateSchema, inclusiveBusinessDaySpan } from '../dates/business-date.js';
import { moneyMinorSchema } from '../i18n/localized-text.js';
import { moneyDisplaySchema } from '../money/display-currency.js';
import { pagedListQuerySchema, pageResponseSchema } from '../page-pagination.js';

import {
  orderItemStatusSchema,
  orderStatusSchema,
  orderTypeSchema,
  paymentStatusSchema,
} from './enums.js';
import { orderLineInputSchema } from './order-line.js';
import { paymentMethodSchema, paymentSchema } from './payment.js';
import { orderApprovalSchema } from './approval.js';

export const createOrderBodySchema = z
  .object({
    clientOrderId: z.uuid(),
    type: orderTypeSchema,
    tableId: z.uuid().optional(),
    /** Dine-in only: join this open bill of the table instead of the default one. */
    billId: z.uuid().optional(),
    /** Dine-in only: open a separate bill for this table (two groups at one table). */
    newBill: z.boolean().optional(),
    billLabel: z.string().trim().min(1).max(60).optional(),
    customerName: z.string().trim().min(1).max(200).optional(),
    pagerNumber: z.number().int().min(1).max(9999).optional(),
    notes: z.string().trim().max(1000).optional(),
    items: z.array(orderLineInputSchema).min(1).max(100),
  })
  .superRefine((body, ctx) => {
    if (body.type === 'dine_in' && body.tableId === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'tableId is required for dine_in',
        path: ['tableId'],
      });
    }
    if (body.type === 'takeaway' && (body.billId !== undefined || body.newBill === true)) {
      ctx.addIssue({
        code: 'custom',
        message: 'bills are only for dine_in',
        path: ['billId'],
      });
    }
    if (body.billId !== undefined && body.newBill === true) {
      ctx.addIssue({
        code: 'custom',
        message: 'billId and newBill cannot be combined',
        path: ['newBill'],
      });
    }
    if (body.type === 'takeaway' && body.tableId !== undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'tableId is forbidden for takeaway',
        path: ['tableId'],
      });
    }
  });

export type CreateOrderBody = z.infer<typeof createOrderBodySchema>;

export const orderItemModifierSchema = z.object({
  id: z.uuid(),
  modifierId: z.uuid(),
  nameSnapshot: z.record(z.string(), z.string()),
  priceDeltaMinor: moneyMinorSchema,
});

export const orderItemSchema = z.object({
  id: z.uuid(),
  productId: z.uuid(),
  productNameSnapshot: z.record(z.string(), z.string()),
  unitPriceMinor: moneyMinorSchema,
  quantity: z.number().int(),
  lineTotalMinor: moneyMinorSchema,
  notes: z.string().nullable(),
  status: orderItemStatusSchema,
  isAddition: z.boolean(),
  seat: z.string().nullable().default(null),
  voidedAt: z.iso.datetime().nullable(),
  voidReason: z.string().nullable(),
  modifiers: z.array(orderItemModifierSchema),
});

export type OrderItem = z.infer<typeof orderItemSchema>;

export const orderMoneySchema = z.object({
  subtotalMinor: moneyMinorSchema,
  discountMinor: moneyMinorSchema,
  taxMinor: moneyMinorSchema,
  totalMinor: moneyMinorSchema,
  currency: z.string().length(3),
  /**
   * Display currency frozen when the order was created (rate and rounding never change afterwards).
   * `null` = the order is shown in `currency`. Amounts on the order stay in `currency`.
   * Defaults to null so payloads from before this field still parse.
   */
  display: moneyDisplaySchema.nullable().default(null),
});

export const orderPaymentSummarySchema = z.object({
  paidMinor: moneyMinorSchema,
  dueMinor: moneyMinorSchema,
});

export const orderSchema = orderMoneySchema.extend({
  id: z.uuid(),
  orgId: z.uuid(),
  branchId: z.uuid(),
  clientOrderId: z.uuid(),
  orderNumber: z.number().int().min(1),
  businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  type: orderTypeSchema,
  status: orderStatusSchema,
  paymentStatus: paymentStatusSchema,
  paidMinor: moneyMinorSchema,
  dueMinor: moneyMinorSchema,
  tableId: z.uuid().nullable(),
  billId: z.uuid().nullable().default(null),
  customerName: z.string().nullable(),
  pagerNumber: z.number().int().nullable(),
  notes: z.string().nullable(),
  version: z.number().int().min(1),
  placedAt: z.iso.datetime().nullable(),
  completedAt: z.iso.datetime().nullable(),
  cancelledAt: z.iso.datetime().nullable(),
  cancelReason: z.string().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export type Order = z.infer<typeof orderSchema>;

export const orderDetailSchema = orderSchema.extend({
  /** Secret for the customer's order-status link; null on orders older than the feature. */
  publicToken: z.string().nullable(),
  items: z.array(orderItemSchema),
  payments: z.array(paymentSchema),
});

export type OrderDetail = z.infer<typeof orderDetailSchema>;

export const orderListItemSchema = orderSchema.extend({
  itemCount: z.number().int().min(0),
  tableLabel: z.string().nullable(),
  paymentMethods: z.array(paymentMethodSchema),
});

export type OrderListItem = z.infer<typeof orderListItemSchema>;

export const orderListQuerySchema = pagedListQuerySchema
  .extend({
    status: orderStatusSchema.optional(),
    businessDate: businessDateSchema.optional(),
    dateFrom: businessDateSchema.optional(),
    dateTo: businessDateSchema.optional(),
    type: orderTypeSchema.optional(),
    paymentMethod: paymentMethodSchema.optional(),
    activeOnly: z
      .enum(['true', 'false'])
      .optional()
      .transform((value) => (value === undefined ? undefined : value === 'true')),
    todayOnly: z
      .enum(['true', 'false'])
      .optional()
      .transform((value) => (value === undefined ? undefined : value === 'true')),
    /** Only orders the daily report counts as sales (not draft, cancelled or refunded). */
    countedOnly: z
      .enum(['true', 'false'])
      .optional()
      .transform((value) => (value === undefined ? undefined : value === 'true')),
    /** Only counted orders that still have money due. */
    unpaidOnly: z
      .enum(['true', 'false'])
      .optional()
      .transform((value) => (value === undefined ? undefined : value === 'true')),
    q: z.string().trim().min(1).max(50).optional(),
  })
  .superRefine((query, ctx) => {
    const { dateFrom, dateTo } = query;
    if (dateFrom === undefined || dateTo === undefined) {
      return;
    }
    if (dateFrom > dateTo) {
      ctx.addIssue({
        code: 'custom',
        message: 'dateFrom must be on or before dateTo',
        path: ['dateFrom'],
      });
      return;
    }
    if (inclusiveBusinessDaySpan(dateFrom, dateTo) > 92) {
      ctx.addIssue({
        code: 'custom',
        message: 'Date range must not exceed 92 days',
        path: ['dateTo'],
      });
    }
  });

export type OrderListQuery = z.infer<typeof orderListQuerySchema>;

export const orderListResponseSchema = pageResponseSchema(orderListItemSchema).extend({
  /**
   * Only on page 1 of a "today only" list of open orders: how many open orders from earlier
   * business days the filter hides. Lets the POS say "N older orders hidden".
   */
  hiddenOlderCount: z.number().int().min(0).optional(),
});

export const changeOrderStatusBodySchema = z.object({
  to: orderStatusSchema,
  expectedVersion: z.number().int().min(1),
  reason: z.string().trim().min(1).max(500).optional(),
  approval: orderApprovalSchema.optional(),
  /** Takes back a status change just made by the same person (ready to preparing, completed to ready). */
  undo: z.boolean().optional(),
  /** Manager/owner moves a completed order back to ready (`orders.reopen`, no time limit). */
  reopen: z.boolean().optional(),
}).refine((body) => body.reopen !== true || body.undo !== true, {
  message: 'reopen and undo cannot be combined',
  path: ['reopen'],
}).refine((body) => body.reopen !== true || (body.reason ?? '').length <= 200, {
  message: 'Reopen reason is at most 200 characters',
  path: ['reason'],
});

export type ChangeOrderStatusBody = z.infer<typeof changeOrderStatusBodySchema>;

export const addOrderItemsBodySchema = z.object({
  expectedVersion: z.number().int().min(1),
  items: z.array(orderLineInputSchema).min(1).max(100),
});

export type AddOrderItemsBody = z.infer<typeof addOrderItemsBodySchema>;

/** Moves a whole order (rounds included) to another table, e.g. when the cashier picked the wrong one. */
export const moveOrderTableBodySchema = z.object({
  expectedVersion: z.number().int().min(1),
  tableId: z.uuid(),
  /** Join this open bill of the target table (needed when it has several). */
  billId: z.uuid().optional(),
  /** Start a separate bill on the target table instead of joining its open bill. */
  newBill: z.boolean().default(false),
});

export type MoveOrderTableBody = z.infer<typeof moveOrderTableBodySchema>;

export const voidOrderItemBodySchema = z.object({
  expectedVersion: z.number().int().min(1),
  reason: z.string().trim().min(1).max(500),
  approval: orderApprovalSchema.optional(),
});

export type VoidOrderItemBody = z.infer<typeof voidOrderItemBodySchema>;

export const orderEventSchema = z.object({
  id: z.uuid(),
  orderId: z.uuid(),
  type: z.string(),
  fromStatus: orderStatusSchema.nullable(),
  toStatus: orderStatusSchema.nullable(),
  payload: z.record(z.string(), z.unknown()),
  actorMembershipId: z.uuid(),
  actorName: z.string().nullable(),
  approvedByMembershipId: z.uuid().nullable(),
  approverName: z.string().nullable(),
  createdAt: z.iso.datetime(),
});

export type OrderEvent = z.infer<typeof orderEventSchema>;

export const orderEventListResponseSchema = z.object({
  items: z.array(orderEventSchema),
});
