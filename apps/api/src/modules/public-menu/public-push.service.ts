import { Inject, Injectable } from '@nestjs/common';

import type { PublicPushSubscription } from '@app/shared';

import { ENV, type Env } from '../../config/config.module';
import { BusinessRuleError, NotFoundError } from '../../core/errors/app-errors';
import { vapidDetails } from '../../core/push/push-config';
import { isAllowedPushEndpoint } from '../../core/push/push-endpoint';

import { PublicOrderService } from './public-order.service';
import { PublicPushRepository } from './public-push.repository';

@Injectable()
export class PublicPushService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly orders: PublicOrderService,
    private readonly repo: PublicPushRepository,
  ) {}

  /** 404 while push is not configured, so the page hides its button. */
  publicKey(): { publicKey: string } {
    const vapid = vapidDetails(this.env);
    if (!vapid) {
      throw new NotFoundError();
    }
    return { publicKey: vapid.publicKey };
  }

  async subscribe(token: string, input: PublicPushSubscription): Promise<void> {
    this.publicKey();
    await this.orders.resolveLink(token);
    if (!isAllowedPushEndpoint(input.endpoint)) {
      throw new BusinessRuleError('PUSH_ENDPOINT_NOT_ALLOWED', 'Unsupported push service', {});
    }
    const result = await this.repo.add(token, input);
    if (result === 'not_found') {
      throw new NotFoundError();
    }
    if (result === 'closed') {
      throw new BusinessRuleError('ORDER_FINISHED', 'This order is already finished', {});
    }
    if (result === 'limit') {
      throw new BusinessRuleError(
        'PUSH_SUBSCRIPTION_LIMIT',
        'Too many devices are following this order',
        {},
      );
    }
  }

  async unsubscribe(token: string, endpoint: string): Promise<void> {
    this.publicKey();
    await this.orders.resolveLink(token);
    await this.repo.remove(token, endpoint);
  }
}
