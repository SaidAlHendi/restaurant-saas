import { z } from 'zod';

import { localizedTextInputSchema } from '../i18n/localized-text.js';

/** The secret in a customer's order-status address (base64url, at least 128 random bits). */
export const publicOrderTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{22,64}$/);

/** What the customer sees: kitchen states folded into six. */
export const publicOrderStatusSchema = z.enum([
  'awaiting_payment',
  'received',
  'preparing',
  'ready',
  'completed',
  'cancelled',
]);

/** No prices, customer data or staff data may ever be added here: the link has no login. */
export const publicOrderPayloadSchema = z.object({
  status: publicOrderStatusSchema,
  pickupNumber: z.number().int().min(1).nullable(),
  orderNumber: z.number().int().min(1),
  items: z.array(z.object({ name: localizedTextInputSchema, quantity: z.number().int().min(1) })),
  branchName: z.string(),
  serverTime: z.string(),
});

export type PublicOrderStatus = z.infer<typeof publicOrderStatusSchema>;
export type PublicOrderPayload = z.infer<typeof publicOrderPayloadSchema>;
