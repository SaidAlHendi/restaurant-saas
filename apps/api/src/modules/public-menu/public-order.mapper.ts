import { createHash } from 'node:crypto';

import type { OrderStatus, PublicOrderPayload, PublicOrderStatus } from '@app/shared';

const PUBLIC_STATUS: Record<OrderStatus, PublicOrderStatus> = {
  draft: 'received',
  placed: 'received',
  preparing: 'preparing',
  ready: 'ready',
  completed: 'completed',
  cancelled: 'cancelled',
  refunded: 'cancelled',
};

export function publicOrderStatus(status: OrderStatus): PublicOrderStatus {
  return PUBLIC_STATUS[status];
}

/** Strong ETag over everything except `serverTime`, which differs on every request. */
export function publicOrderEtag(payload: PublicOrderPayload): string {
  const { serverTime: _serverTime, ...stable } = payload;
  const hash = createHash('sha256').update(JSON.stringify(stable)).digest('base64url');
  return `"${hash}"`;
}
