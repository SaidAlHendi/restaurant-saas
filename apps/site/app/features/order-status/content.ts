import type { LandingLocale } from '../../lib/locale.js';

export type OrderStatusCopy = {
  title: string;
  pickupNumber: string;
  orderNumber: string;
  items: string;
  steps: readonly [string, string, string, string];
  stepsLabel: string;
  headline: Record<
    'awaiting_payment' | 'received' | 'preparing' | 'ready' | 'completed' | 'cancelled',
    string
  >;
  enableSound: string;
  soundOn: string;
  offline: string;
  notFound: string;
  unavailable: string;
  loading: string;
  otherLanguage: string;
};

export const ORDER_STATUS_COPY: Record<LandingLocale, OrderStatusCopy> = {
  en: {
    title: 'Your order',
    pickupNumber: 'Pickup number',
    orderNumber: 'Order',
    items: 'Items',
    steps: ['Received', 'Preparing', 'Ready', 'Picked up'],
    stepsLabel: 'Order progress',
    headline: {
      awaiting_payment: 'Waiting for payment at the counter',
      received: 'We have your order',
      preparing: 'Your order is being prepared',
      ready: 'Your order is ready!',
      completed: 'Picked up. Enjoy!',
      cancelled: 'This order was cancelled. Please ask the staff.',
    },
    enableSound: 'Enable sound',
    soundOn: 'Sound is on',
    offline: 'No connection. Trying again…',
    notFound: 'We could not find this order.',
    unavailable: 'Order tracking is not available for this restaurant right now.',
    loading: 'Loading your order…',
    otherLanguage: 'العربية',
  },
  ar: {
    title: 'طلبك',
    pickupNumber: 'رقم الاستلام',
    orderNumber: 'الطلب',
    items: 'الأصناف',
    steps: ['تم الاستلام', 'قيد التحضير', 'جاهز', 'تم التسليم'],
    stepsLabel: 'مراحل الطلب',
    headline: {
      awaiting_payment: 'بانتظار الدفع عند الكاشير',
      received: 'وصلنا طلبك',
      preparing: 'طلبك قيد التحضير',
      ready: 'طلبك جاهز!',
      completed: 'تم تسليم الطلب. بالهناء والشفاء!',
      cancelled: 'أُلغي هذا الطلب. يرجى مراجعة الموظفين.',
    },
    enableSound: 'تفعيل الصوت',
    soundOn: 'الصوت مفعّل',
    offline: 'لا يوجد اتصال. نحاول مجدداً…',
    notFound: 'لم نعثر على هذا الطلب.',
    unavailable: 'تتبع الطلبات غير متاح لهذا المطعم حالياً.',
    loading: 'جارٍ تحميل طلبك…',
    otherLanguage: 'English',
  },
};
