/**
 * Per visitor address. One phone polls 12 times a minute; many guests share one address on the
 * restaurant's Wi-Fi, so this leaves room for about 50 of them.
 */
export const PUBLIC_ORDER_RATE_LIMIT = { limit: 600, ttl: 60_000 } as const;

/** Subscribing is rare: a few calls per guest, even with a full room on one Wi-Fi. */
export const PUBLIC_PUSH_RATE_LIMIT = { limit: 120, ttl: 60_000 } as const;

/**
 * The visitor's address. Behind Cloudflare `req.ip` is the proxy, so every guest would share one
 * bucket; `cf-connecting-ip` is trustworthy only while the API takes traffic from Cloudflare alone.
 */
export function publicClientIp(req: Record<string, unknown>): string {
  const headers = req['headers'] as Record<string, string | string[] | undefined> | undefined;
  const forwarded = headers?.['cf-connecting-ip'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded;
  }
  return typeof req['ip'] === 'string' ? req['ip'] : 'unknown';
}
