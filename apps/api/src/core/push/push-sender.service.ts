import { Inject, Injectable, Logger } from '@nestjs/common';

import { ENV, type Env } from '../../config/config.module';
import type { OutboxEventRow } from '../outbox/event-publisher';

import { vapidDetails, type VapidDetails } from './push-config';
import { isAllowedPushEndpoint } from './push-endpoint';
import { orderReadyMessage, type PushOrder } from './push-message';
import { PUSH_TRANSPORT, type PushTransport } from './push-transport';
import { PushRepository, type PendingSubscription } from './push.repository';

/** A notification about a ready order is stale after an hour. */
const TTL_SECONDS = 60 * 60;
const SEND_TIMEOUT_MS = 10_000;
/** "Try later" answers, unlike the other 4xx which mean the subscription is no good. */
const RETRYABLE_4XX = [408, 429];

function statusCodeOf(error: unknown): number | undefined {
  const code = (error as { statusCode?: unknown } | null)?.statusCode;
  return typeof code === 'number' ? code : undefined;
}

@Injectable()
export class PushSenderService {
  private readonly logger = new Logger(PushSenderService.name);

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly repo: PushRepository,
    @Inject(PUSH_TRANSPORT) private readonly transport: PushTransport,
  ) {}

  /**
   * Notifies every browser still waiting for this order. Throws when some could not be reached, so
   * the outbox retries; those already notified are skipped then.
   */
  async handle(event: OutboxEventRow): Promise<void> {
    const vapid = vapidDetails(this.env);
    if (!vapid) {
      return;
    }
    const order = await this.repo.findOrder(event.orgId, event.aggregateId);
    // Taken back or already handed over since the event was written: nothing to announce.
    if (order?.status !== 'ready') {
      return;
    }
    const pending = await this.repo.listPending(event.orgId, event.aggregateId);
    const results = await Promise.allSettled(
      pending.map((subscription) => this.sendOne(vapid, order, subscription)),
    );
    const failed = results.filter((result) => result.status === 'rejected');
    if (failed.length > 0) {
      const codes = failed.map((result) => statusCodeOf(result.reason) ?? 'network');
      // Kept in the outbox row and the logs: counts and status codes only, no addresses or keys.
      throw new Error(
        `push delivery failed for ${String(failed.length)} of ${String(pending.length)} (${codes.join(', ')})`,
      );
    }
  }

  private async sendOne(
    vapidKeys: VapidDetails,
    order: PushOrder,
    subscription: PendingSubscription,
  ): Promise<void> {
    if (!isAllowedPushEndpoint(subscription.endpoint)) {
      await this.repo.remove(subscription.id);
      return;
    }
    try {
      await this.transport.sendNotification(
        {
          endpoint: subscription.endpoint,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth },
        },
        orderReadyMessage(order, subscription.locale),
        { vapidDetails: vapidKeys, TTL: TTL_SECONDS, urgency: 'high', timeout: SEND_TIMEOUT_MS },
      );
    } catch (error: unknown) {
      const status = statusCodeOf(error);
      if (status === undefined || status < 400 || status >= 500 || RETRYABLE_4XX.includes(status)) {
        // Only the code goes on: the library's error carries the endpoint.
        throw Object.assign(new Error('push send failed'), { statusCode: status });
      }
      // 404 and 410: the browser dropped the subscription, which is normal.
      if (status !== 404 && status !== 410) {
        this.logger.warn({ statusCode: status }, 'push rejected; subscription removed');
      }
      await this.repo.remove(subscription.id);
      return;
    }
    await this.repo.markNotified(subscription.id);
  }
}
