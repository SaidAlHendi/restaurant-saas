import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';

import type { PublicPushSubscription } from '@app/shared';

import { DRIZZLE, type DrizzleDb } from '../../core/db/db.module';
import { newUuidV7 } from '../../lib/uuid';

export type AddPushSubscriptionResult = 'ok' | 'not_found' | 'closed' | 'limit';

/** Database errors quote their parameters, which here are secrets: keep only the code. */
async function withoutSecrets<T>(query: Promise<T>): Promise<T> {
  try {
    return await query;
  } catch (error: unknown) {
    const code = (error as { cause?: { code?: unknown } }).cause?.code;
    throw new Error(
      `push subscription query failed (${typeof code === 'string' ? code : 'unknown'})`,
    );
  }
}

/** The visitor has no organization context, so writes go through SECURITY DEFINER functions. */
@Injectable()
export class PublicPushRepository {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDb) {}

  async add(token: string, input: PublicPushSubscription): Promise<AddPushSubscriptionResult> {
    const result = await withoutSecrets(
      this.db.execute(sql`
        SELECT public.public_add_push_subscription(
          ${token}, ${newUuidV7()}::uuid, ${input.endpoint},
          ${input.keys.p256dh}, ${input.keys.auth}, ${input.locale}
        ) AS result
      `),
    );
    return (result.rows[0] as { result: AddPushSubscriptionResult }).result;
  }

  async remove(token: string, endpoint: string): Promise<void> {
    await withoutSecrets(
      this.db.execute(sql`SELECT public.public_remove_push_subscription(${token}, ${endpoint})`),
    );
  }
}
