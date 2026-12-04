import type { LandingLocale } from '../../lib/locale.js';
import { otherLocale } from '../../lib/locale.js';
import type { OrderStatusLoaderData } from '../../lib/order-status-loader.server.js';

import { ORDER_STATUS_COPY } from './content.js';
import { isFinalStatus, itemName, pickupDisplayNumber, stepStates } from './order-status.utils.js';
import { useOrderStatusPoll } from './use-order-status-poll.js';
import { usePushNotifications } from './use-push-notifications.js';
import { useReadyAlerts } from './use-ready-alerts.js';

export function useOrderStatusPage(data: OrderStatusLoaderData, locale: LandingLocale) {
  const copy = ORDER_STATUS_COPY[locale];
  const { order, problem } = useOrderStatusPoll({
    url: data.pollUrl,
    initialOrder: data.order,
    initialEtag: data.etag,
  });
  const alerts = useReadyAlerts(order?.status ?? null);

  // A link that stopped working beats whatever was last on screen.
  const dead = data.problem ?? (problem === 'offline' ? null : problem);
  const states = order === null ? null : stepStates(order.status);
  const push = usePushNotifications({
    orderUrl: data.pollUrl,
    locale,
    active: dead === null && order !== null && !isFinalStatus(order.status),
  });

  return {
    copy,
    languageHref: `?lang=${otherLocale(locale)}`,
    message: dead !== null ? copy[dead] : order === null ? copy.loading : null,
    offline: dead === null && problem === 'offline',
    order:
      dead !== null || order === null
        ? null
        : {
            branchName: order.branchName,
            headline: copy.headline[order.status],
            ready: order.status === 'ready',
            pickupNumber: String(pickupDisplayNumber(order)),
            orderNumber: `${copy.orderNumber} #${String(order.orderNumber)}`,
            steps:
              states?.map((state, index) => ({ label: copy.steps[index] ?? '', state })) ?? null,
            items: order.items.map((item, index) => ({
              key: String(index),
              name: itemName(item.name, locale),
              quantity: `${String(item.quantity)}×`,
            })),
            showSoundButton: !isFinalStatus(order.status),
          },
    soundOn: alerts.soundOn,
    onEnableSound: alerts.enableSound,
    pushState: push.state,
    onEnablePush: push.enable,
    onDisablePush: push.disable,
    pushDisableFailed: push.disableFailed,
  };
}
