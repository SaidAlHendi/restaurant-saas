import { publicOrderPayloadSchema, type PublicOrderPayload } from '@app/shared';

import { getBrowserApiUrl, getSiteEnv } from './env.server.js';

export type OrderStatusLoaderData = {
  /** Address the visitor's browser polls. */
  pollUrl: string;
  order: PublicOrderPayload | null;
  etag: string | null;
  problem: 'notFound' | 'unavailable' | null;
};

/** Headers for the page and its data requests: the address is a secret and the content is live. */
export const ORDER_STATUS_HEADERS = {
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
};

/**
 * First paint for `/o/:token`. When the API cannot answer, the page still renders and the browser
 * keeps trying.
 */
export async function loadOrderStatus(
  token: string,
  request: Request,
): Promise<{ data: OrderStatusLoaderData; status: number }> {
  const path = `/v1/public/orders/${encodeURIComponent(token)}`;
  const base: OrderStatusLoaderData = {
    pollUrl: new URL(path, getBrowserApiUrl()).toString(),
    order: null,
    etag: null,
    problem: null,
  };
  // The API rate limits per visitor, not per site server.
  const visitorIp = request.headers.get('cf-connecting-ip');
  try {
    const res = await fetch(new URL(path, getSiteEnv().PUBLIC_API_URL), {
      cache: 'no-store',
      headers: visitorIp ? { 'cf-connecting-ip': visitorIp } : {},
      signal: AbortSignal.timeout(5_000),
    });
    if (res.status === 404) {
      return { data: { ...base, problem: 'notFound' }, status: 404 };
    }
    if (res.status === 410) {
      return { data: { ...base, problem: 'unavailable' }, status: 410 };
    }
    if (!res.ok) {
      return { data: base, status: 200 };
    }
    const order = publicOrderPayloadSchema.parse(await res.json());
    return { data: { ...base, order, etag: res.headers.get('etag') }, status: 200 };
  } catch (error: unknown) {
    // The URL holds the token, so only the error itself is logged.
    console.error('Order status could not be loaded', error instanceof Error ? error.name : error);
    return { data: base, status: 200 };
  }
}
