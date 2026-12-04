import { data, useRouteLoaderData } from 'react-router';

import { OrderStatusView } from '../features/order-status/OrderStatusView.js';
import { useOrderStatusPage } from '../features/order-status/use-order-status-page.js';
import {
  loadOrderStatus,
  ORDER_STATUS_HEADERS,
  type OrderStatusLoaderData,
} from '../lib/order-status-loader.server.js';
import type { RootLoaderData } from '../lib/root-data.js';

export async function loader({
  params,
  request,
}: {
  params: { token?: string };
  request: Request;
}) {
  const result = await loadOrderStatus(params.token ?? '', request);
  return data(result.data, { status: result.status, headers: ORDER_STATUS_HEADERS });
}

export function headers() {
  return ORDER_STATUS_HEADERS;
}

export function meta() {
  return [
    { title: 'Sahtain' },
    { name: 'robots', content: 'noindex, nofollow' },
    { name: 'referrer', content: 'no-referrer' },
    { name: 'apple-mobile-web-app-capable', content: 'yes' },
    { name: 'apple-mobile-web-app-title', content: 'Sahtain' },
  ];
}

export default function OrderStatusRoute({ loaderData }: { loaderData: OrderStatusLoaderData }) {
  const locale = useRouteLoaderData<RootLoaderData>('root')?.locale === 'ar' ? 'ar' : 'en';
  // Keyed by address so another order never inherits this one's state.
  return <OrderStatus key={loaderData.pollUrl} data={loaderData} locale={locale} />;
}

function OrderStatus(props: { data: OrderStatusLoaderData; locale: 'ar' | 'en' }) {
  const vm = useOrderStatusPage(props.data, props.locale);
  return <OrderStatusView {...vm} />;
}
