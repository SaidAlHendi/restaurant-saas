import { createZodDto } from 'nestjs-zod';

import { publicPushSubscriptionSchema, publicPushUnsubscribeSchema } from '@app/shared';

export class PublicPushSubscriptionDto extends createZodDto(publicPushSubscriptionSchema) {}
export class PublicPushUnsubscribeDto extends createZodDto(publicPushUnsubscribeSchema) {}
