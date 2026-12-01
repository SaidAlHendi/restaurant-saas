export type PushOrder = {
  publicToken: string;
  orderNumber: number;
  pagerNumber: number | null;
};

const TEXT = {
  en: {
    title: 'Your order is ready!',
    body: (n: number) => `Pickup number ${String(n)}. Please collect it at the counter.`,
  },
  ar: {
    title: 'طلبك جاهز!',
    body: (n: number) => `رقم الاستلام ${String(n)}. يرجى استلامه من الكاشير.`,
  },
};

/** Shown on a lock screen: the pickup number only, never item names or anything personal. */
export function orderReadyMessage(order: PushOrder, locale: 'ar' | 'en'): string {
  const pickupNumber = order.pagerNumber ?? order.orderNumber;
  const text = TEXT[locale];
  return JSON.stringify({
    pickupNumber,
    title: text.title,
    body: text.body(pickupNumber),
    url: `/o/${order.publicToken}`,
    tag: `order-${String(order.orderNumber)}`,
    lang: locale,
    dir: locale === 'ar' ? 'rtl' : 'ltr',
  });
}
