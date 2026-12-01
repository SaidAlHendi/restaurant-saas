import { Inject, Injectable } from '@nestjs/common';

import { publicOrderTokenSchema, type PublicOrderPayload } from '@app/shared';

import { CLOCK, type Clock } from '../../core/clock/clock.tokens';
import { DRIZZLE, type DrizzleDb } from '../../core/db/db.module';
import { withOrg, type DrizzleTx } from '../../core/db/with-org';
import { GoneError, NotFoundError } from '../../core/errors/app-errors';
import { EntitlementsService } from '../billing/entitlements.service';

import { PUBLIC_ORDER_FINAL_TTL_MS, publicOrderStatus } from './public-order.mapper';
import { PublicOrderRepository } from './public-order.repository';

@Injectable()
export class PublicOrderService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDb,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly repo: PublicOrderRepository,
    private readonly entitlements: EntitlementsService,
  ) {}

  /**
   * The order behind a link, or the same 404 / 410 everywhere a token is accepted: unknown link,
   * restaurant gone, plan without the feature, or finished more than a day ago.
   */
  async resolveLink(token: string): Promise<{ orgId: string; orderId: string; token: string }> {
    const { orgId, orderId } = await this.resolveEntitled(token);
    await withOrg(this.db, orgId, (tx) => this.findLiveOrder(tx, orgId, orderId));
    return { orgId, orderId, token };
  }

  private async resolveEntitled(token: string): Promise<{ orgId: string; orderId: string }> {
    // A malformed token still runs the lookup (with a value that matches nothing), so it cannot
    // be told apart from an unknown one by response time.
    const parsed = publicOrderTokenSchema.safeParse(token);
    const resolved = await this.repo.resolveOrder(parsed.success ? parsed.data : '');
    if (!resolved) {
      throw new NotFoundError();
    }
    if (resolved.org_status === 'cancelled' || resolved.org_status === 'suspended') {
      throw new GoneError();
    }
    const orgId = resolved.org_id;
    if (!(await this.entitlements.can(orgId, 'ordering.status_page'))) {
      throw new NotFoundError();
    }
    return { orgId, orderId: resolved.order_id };
  }

  async getOrder(token: string): Promise<PublicOrderPayload> {
    const { orgId, orderId } = await this.resolveEntitled(token);
    return withOrg(this.db, orgId, async (tx) => {
      const order = await this.findLiveOrder(tx, orgId, orderId);
      const items = await this.repo.listItems(tx, orgId, orderId);
      return {
        status: publicOrderStatus(order.status),
        pickupNumber: order.pagerNumber,
        orderNumber: order.orderNumber,
        items,
        branchName: order.branchName,
        serverTime: this.clock.now().toISOString(),
      };
    });
  }

  private async findLiveOrder(tx: DrizzleTx, orgId: string, orderId: string) {
    const order = await this.repo.findOrder(tx, orgId, orderId);
    if (!order) {
      throw new NotFoundError();
    }
    // A finished order's link stops working after a day, so an old receipt shows nothing.
    if (['completed', 'cancelled', 'refunded'].includes(order.status)) {
      const finishedAt = order.completedAt ?? order.cancelledAt ?? order.updatedAt;
      if (this.clock.now().getTime() - finishedAt.getTime() > PUBLIC_ORDER_FINAL_TTL_MS) {
        throw new NotFoundError();
      }
    }
    return order;
  }
}
