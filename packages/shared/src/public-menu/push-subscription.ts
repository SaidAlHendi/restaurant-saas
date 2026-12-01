import { z } from 'zod';

const base64Url = (min: number, max: number) =>
  z
    .string()
    .min(min)
    .max(max)
    .regex(/^[A-Za-z0-9_-]+={0,2}$/);

const endpoint = z.string().min(1).max(2048);

/** What a browser's `PushSubscription` gives, plus the language of the notification. */
export const publicPushSubscriptionSchema = z.object({
  endpoint,
  keys: z.object({
    /** An uncompressed P-256 point: 65 bytes. */
    p256dh: base64Url(87, 88),
    /** 16 bytes. */
    auth: base64Url(22, 24),
  }),
  locale: z.enum(['ar', 'en']),
});

export const publicPushUnsubscribeSchema = z.object({ endpoint });

export const publicPushKeySchema = z.object({ publicKey: z.string().min(1) });

export type PublicPushSubscription = z.infer<typeof publicPushSubscriptionSchema>;
export type PublicPushUnsubscribe = z.infer<typeof publicPushUnsubscribeSchema>;
