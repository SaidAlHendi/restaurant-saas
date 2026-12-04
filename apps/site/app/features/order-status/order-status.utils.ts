import type { PublicOrderPayload, PublicOrderStatus } from '@app/shared';

import type { LandingLocale } from '../../lib/locale.js';

export type StepState = 'done' | 'current' | 'todo';

const STEP_ORDER: readonly PublicOrderStatus[] = ['received', 'preparing', 'ready', 'completed'];

/** Nothing changes after these, so polling stops. */
export function isFinalStatus(status: PublicOrderStatus): boolean {
  return status === 'completed' || status === 'cancelled';
}

/** State of each of the four steps; null for a cancelled order, which has no progress. */
export function stepStates(status: PublicOrderStatus): StepState[] | null {
  const current = STEP_ORDER.indexOf(status);
  if (current === -1) {
    return null;
  }
  return STEP_ORDER.map((_, index) => {
    if (index < current || (index === current && status === 'completed')) {
      return 'done';
    }
    return index === current ? 'current' : 'todo';
  });
}

/** The big number: the pager if the order has one, else the order number (as on the Ready screen). */
export function pickupDisplayNumber(order: PublicOrderPayload): number {
  return order.pickupNumber ?? order.orderNumber;
}

/** The item name in the page language, else whichever language the restaurant filled in. */
export function itemName(name: Record<string, string>, locale: LandingLocale): string {
  const preferred = name[locale]?.trim();
  if (preferred) {
    return preferred;
  }
  return Object.values(name).find((value) => value.trim().length > 0) ?? '';
}
