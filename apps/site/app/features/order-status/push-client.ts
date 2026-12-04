import { publicPushKeySchema } from '@app/shared';

import { base64UrlToBytes } from './push-support.js';

export const SERVICE_WORKER_URL = '/order-push-sw.js';
export const SERVICE_WORKER_SCOPE = '/o/';

/** Null when the API has push turned off, or cannot be reached. */
export async function fetchPushKey(orderUrl: string): Promise<string | null> {
  try {
    const res = await fetch(new URL('/v1/public/push/key', orderUrl), {
      referrerPolicy: 'no-referrer',
    });
    if (!res.ok) {
      return null;
    }
    return publicPushKeySchema.parse(await res.json()).publicKey;
  } catch {
    return null;
  }
}

function hasKey(subscription: PushSubscription, key: Uint8Array): boolean {
  const used = subscription.options.applicationServerKey;
  if (!used) {
    return true;
  }
  const bytes = new Uint8Array(used);
  return bytes.length === key.length && bytes.every((byte, i) => byte === key[i]);
}

/**
 * Stops notifications for this order. The browser's own subscription stays, because other orders on
 * this phone may use it; the server just forgets it for this order.
 */
export async function unsubscribeFromOrder(orderUrl: string): Promise<void> {
  const { pushManager } = await navigator.serviceWorker.ready;
  const subscription = await pushManager.getSubscription();
  if (!subscription) {
    return;
  }
  const res = await fetch(`${orderUrl}/push-subscription`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    referrerPolicy: 'no-referrer',
    body: JSON.stringify({ endpoint: subscription.endpoint }),
  });
  if (!res.ok) {
    throw new Error(`unsubscribe failed: ${String(res.status)}`);
  }
}

/**
 * Subscribes this browser and tells the API to notify it about this order. Safe to repeat: the
 * browser keeps one subscription and the API keeps one row for it.
 */
export async function subscribeToOrder(
  orderUrl: string,
  publicKey: string,
  locale: 'ar' | 'en',
): Promise<void> {
  await navigator.serviceWorker.register(SERVICE_WORKER_URL, { scope: SERVICE_WORKER_SCOPE });
  const { pushManager } = await navigator.serviceWorker.ready;
  const key = base64UrlToBytes(publicKey);
  let subscription = await pushManager.getSubscription();
  // Left over from an older server key: it would be refused by the push service.
  if (subscription && !hasKey(subscription, key)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key,
  });
  const { endpoint, keys } = subscription.toJSON();
  const res = await fetch(`${orderUrl}/push-subscription`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    referrerPolicy: 'no-referrer',
    body: JSON.stringify({ endpoint, keys, locale }),
  });
  if (!res.ok) {
    throw new Error(`subscribe failed: ${String(res.status)}`);
  }
}
