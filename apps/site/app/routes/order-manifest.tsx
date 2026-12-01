import { publicOrderTokenSchema } from '@app/shared';

import { isLandingLocale } from '../lib/locale.js';
import { ORDER_STATUS_HEADERS } from '../lib/order-status-loader.server.js';
import { buildOrderManifest } from '../lib/order-manifest.js';

export function loader({ params, request }: { params: { token?: string }; request: Request }) {
  const token = publicOrderTokenSchema.safeParse(params.token);
  if (!token.success) {
    throw new Response('Not found', { status: 404, headers: ORDER_STATUS_HEADERS });
  }
  const lang = new URL(request.url).searchParams.get('lang');
  const manifest = buildOrderManifest(token.data, isLandingLocale(lang) ? lang : null);
  return new Response(JSON.stringify(manifest), {
    headers: {
      ...ORDER_STATUS_HEADERS,
      'Content-Type': 'application/manifest+json; charset=utf-8',
    },
  });
}
