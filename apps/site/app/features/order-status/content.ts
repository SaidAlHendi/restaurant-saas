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
  push: {
    enable: string;
    enabled: string;
    blocked: string;
    error: string;
    iosTitle: string;
    iosSteps: readonly [string, string];
    iosAfter: string;
    disable: string;
    disableError: string;
  };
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
    push: {
      enable: 'Enable notifications',
      enabled: 'Notifications are on. We will tell you when your order is ready.',
      blocked:
        'Notifications are blocked. To turn them on, allow notifications for this site in your browser settings, then come back to this page.',
      error: 'Could not turn on notifications. Please try again.',
      iosTitle: 'Get a notification on your iPhone',
      iosSteps: ['Tap the Share button, in Safari or in your browser’s menu.', 'Choose “Add to Home Screen”.'],
      iosAfter:
        'Then open Sahtain from your Home Screen and tap “Enable notifications” there. This has to be done in that app, not here in the browser.',
      disable: 'Turn off notifications',
      disableError: 'Could not turn off notifications. Please try again.',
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
    push: {
      enable: 'تفعيل الإشعارات',
      enabled: 'الإشعارات مفعّلة. سنخبرك عندما يصبح طلبك جاهزاً.',
      blocked:
        'الإشعارات محظورة. لتفعيلها، اسمح بالإشعارات لهذا الموقع من إعدادات المتصفح ثم عد إلى هذه الصفحة.',
      error: 'تعذّر تفعيل الإشعارات. حاول مرة أخرى.',
      iosTitle: 'احصل على إشعار على الآيفون',
      iosSteps: ['اضغط على زر المشاركة، في Safari أو في قائمة متصفحك.', 'اختر «إضافة إلى الشاشة الرئيسية».'],
      iosAfter:
        'بعدها افتح «Sahtain» من الشاشة الرئيسية واضغط على «تفعيل الإشعارات» هناك. يجب أن يتم ذلك داخل ذلك التطبيق وليس هنا في المتصفح.',
      disable: 'إيقاف الإشعارات',
      disableError: 'تعذّر إيقاف الإشعارات. حاول مرة أخرى.',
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
