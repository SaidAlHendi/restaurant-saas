import * as webpush from 'web-push';

export type PushTransport = Pick<typeof webpush, 'sendNotification'>;

export const PUSH_TRANSPORT = Symbol('PUSH_TRANSPORT');

export const webPushTransport: PushTransport = { sendNotification: webpush.sendNotification };
