import { createHash } from 'node:crypto';

import type { OrderStatus, PublicOrderPayload, PublicOrderStatus } from '@app/shared';

const PUBLIC_STATUS: Record<OrderStatus, PublicOrderStatus> = {
  draft: 'awaiting_payment',
  placed: 'received',
  preparing: 'preparing',
  ready: 'ready',
  completed: 'completed',
  cancelled: 'cancelled',
  refunded: 'cancelled',
};

/** The link stops working this long after the order is completed or cancelled. */
export const PUBLIC_ORDER_FINAL_TTL_MS = 24 * 60 * 60 * 1000;

export function publicOrderStatus(status: OrderStatus): PublicOrderStatus {
  return PUBLIC_STATUS[status];
}

/** Strong ETag over everything except `serverTime`, which differs on every request. */
export function publicOrderEtag(payload: PublicOrderPayload): string {
  const { serverTime: _serverTime, ...stable } = payload;
  const hash = createHash('sha256').update(JSON.stringify(stable)).digest('base64url');
  return `"${hash}"`;
}
