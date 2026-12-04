import { randomBytes } from 'node:crypto';

import { Inject, Injectable, forwardRef } from '@nestjs/common';

import { BusinessRuleError, NotFoundError } from '../../core/errors/app-errors';
import { DRIZZLE, type DrizzleDb } from '../../core/db/db.module';
import { OutboxService } from '../../core/outbox/outbox.service';
import { RealtimeKickService } from '../../core/realtime/realtime-kick.service';
import { withOrg, type DrizzleTx } from '../../core/db/with-org';
import type { RequestContext } from '../../core/context/request-context';
import { newUuidV7 } from '../../lib/uuid';
import { BillingService } from '../billing/billing.service';
import { EntitlementsService } from '../billing/entitlements.service';
import { slugifyBase, slugWithSuffix } from '../../lib/slug';
import type {
  Branch,
  BranchDisplayLink,
  CreateBranchBody,
  PatchBranchBody,
  SystemRoleKey,
} from '@app/shared';
import { pageMeta, pageWindow, type PageQuery } from '@app/shared';

import { OUTBOX_BRANCH_SETTINGS_UPDATED } from './tenancy.constants';
import { TenancyRepository } from './tenancy.repository';
import { OrgSettingsService } from './org-settings.service';

function mapBranchRow(b: {
  id: string;
  orgId: string;
  name: string;
  slug: string;
  timezone: string;
  currency: string;
  taxRateBp: number;
  taxInclusive: boolean;
  dayStartHour: number;
  address: string | null;
  receiptHeader: string | null;
  receiptFooter: string | null;
  payBeforeSend: boolean;
  acceptsCard: boolean;
  pagerEnabled: boolean;
  supportsDineIn: boolean;
  supportsTakeaway: boolean;
  isActive: boolean;
}): Branch {
  return {
    id: b.id,
    orgId: b.orgId,
    name: b.name,
    slug: b.slug,
    timezone: b.timezone,
    currency: b.currency,
    taxRateBp: b.taxRateBp,
    taxInclusive: b.taxInclusive,
    dayStartHour: b.dayStartHour,
    address: b.address,
    receiptHeader: b.receiptHeader,
    receiptFooter: b.receiptFooter,
    payBeforeSend: b.payBeforeSend,
    acceptsCard: b.acceptsCard,
    pagerEnabled: b.pagerEnabled,
    supportsDineIn: b.supportsDineIn,
    supportsTakeaway: b.supportsTakeaway,
    isActive: b.isActive,
  };
}

@Injectable()
export class BranchesService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDb,
    private readonly repo: TenancyRepository,
    private readonly orgSettings: OrgSettingsService,
    private readonly outbox: OutboxService,
    private readonly realtimeKick: RealtimeKickService,
    @Inject(forwardRef(() => BillingService)) private readonly billing: BillingService,
    private readonly entitlements: EntitlementsService,
  ) {}

  list(ctx: RequestContext, query: PageQuery = {}) {
    return withOrg(this.db, ctx.orgId, async (tx) => {
      const rows = await this.repo.listBranches(tx, ctx.orgId, pageWindow(query));
      const total = await this.repo.countBranches(tx, ctx.orgId);
      return {
        items: rows.map((b) => mapBranchRow(b)),
        ...pageMeta(query, total),
      };
    });
  }

  getDisplayLink(ctx: RequestContext, branchId: string): Promise<BranchDisplayLink> {
    return withOrg(this.db, ctx.orgId, async (tx) => {
      const branch = await this.repo.findBranchById(tx, branchId);
      if (!branch || branch.orgId !== ctx.orgId) {
        throw new NotFoundError();
      }
      return { token: branch.displayToken };
    });
  }

  /** Creates the secret Ready-screen address, or replaces it (the old address stops working). */
  async rotateDisplayLink(ctx: RequestContext, branchId: string): Promise<BranchDisplayLink> {
    const link = await withOrg(this.db, ctx.orgId, async (tx) => {
      const branch = await this.repo.findBranchById(tx, branchId);
      if (!branch || branch.orgId !== ctx.orgId) {
        throw new NotFoundError();
      }
      await this.entitlements.assertFeature(ctx.orgId, 'ordering.pager', tx);
      const token = randomBytes(24).toString('base64url');
      const updated = await this.repo.updateBranch(tx, branchId, { displayToken: token });
      if (!updated) {
        throw new NotFoundError();
      }
      return { token };
    });
    // After the commit, so a screen that reconnects at once cannot slip in with the old address.
    this.realtimeKick.disconnectDisplay(branchId);
    return link;
  }

  listPinUsers(ctx: RequestContext, branchId: string) {
    return withOrg(this.db, ctx.orgId, async (tx) => {
      const branch = await this.repo.findBranchById(tx, branchId);
      if (!branch || branch.orgId !== ctx.orgId) {
        throw new NotFoundError();
      }
      const rows = await this.repo.listPinUsersForBranch(tx, branchId);
      return {
        items: rows.map((row) => ({
          membershipId: row.membership_id,
          name: row.name,
          roleKey: row.role_key as SystemRoleKey,
        })),
      };
    });
  }

  async create(ctx: RequestContext, body: CreateBranchBody) {
    const branch = await withOrg(this.db, ctx.orgId, async (tx) => {
      await this.assertBranchCurrencyMatchesOrg(tx, ctx.orgId, body.currency);
      await this.billing.assertCanActivateBranch(tx, ctx.orgId);
      const base = body.slug ?? (slugifyBase(body.name) || 'branch');
      let slug = base;
      let suffix = 0;
      while (await this.repo.branchSlugExistsInOrg(tx, ctx.orgId, slug)) {
        suffix += 1;
        slug = slugWithSuffix(base, suffix);
      }
      const inserted = await this.repo.insertBranch(tx, {
        id: newUuidV7(),
        orgId: ctx.orgId,
        name: body.name,
        slug,
        timezone: body.timezone,
        currency: body.currency,
        taxRateBp: body.taxRateBp,
        taxInclusive: body.taxInclusive,
        dayStartHour: body.dayStartHour,
      });
      return mapBranchRow(inserted);
    });
    await this.billing.syncBranchQuantity(ctx.orgId);
    return branch;
  }

  async patch(ctx: RequestContext, branchId: string, body: PatchBranchBody) {
    const branch = await withOrg(this.db, ctx.orgId, async (tx) => {
      // Lock first: an order being placed must wait for this change (and see it), not slip past the count.
      const existing = await this.repo.findBranchByIdLocked(tx, branchId, 'update');
      if (!existing || existing.orgId !== ctx.orgId) {
        throw new NotFoundError();
      }
      if (body.currency !== undefined) {
        await this.assertBranchCurrencyMatchesOrg(tx, ctx.orgId, body.currency);
      }
      if (body.pagerEnabled === true && !existing.pagerEnabled) {
        await this.entitlements.assertFeature(ctx.orgId, 'ordering.pager', tx);
      }
      if (body.isActive === true && !existing.isActive) {
        await this.billing.assertCanActivateBranch(tx, ctx.orgId);
      }
      const nextDineIn = body.supportsDineIn ?? existing.supportsDineIn;
      const nextTakeaway = body.supportsTakeaway ?? existing.supportsTakeaway;
      if (!nextDineIn && !nextTakeaway) {
        throw new BusinessRuleError(
          'ORDER_TYPE_REQUIRED',
          'A branch must support at least one order type',
        );
      }
      if (body.supportsDineIn === false && existing.supportsDineIn) {
        await this.assertNoOpenWorkOfType(tx, branchId, 'dine_in');
      }
      if (body.supportsTakeaway === false && existing.supportsTakeaway) {
        await this.assertNoOpenWorkOfType(tx, branchId, 'takeaway');
      }
      const updated = await this.repo.updateBranch(tx, branchId, {
        name: body.name,
        timezone: body.timezone,
        currency: body.currency,
        taxRateBp: body.taxRateBp,
        taxInclusive: body.taxInclusive,
        dayStartHour: body.dayStartHour,
        address: body.address,
        receiptHeader: body.receiptHeader,
        receiptFooter: body.receiptFooter,
        payBeforeSend: body.payBeforeSend,
        acceptsCard: body.acceptsCard,
        pagerEnabled: body.pagerEnabled,
        supportsDineIn: body.supportsDineIn,
        supportsTakeaway: body.supportsTakeaway,
        isActive: body.isActive,
      });
      if (!updated) {
        throw new NotFoundError();
      }

      await this.outbox.write(tx, {
        orgId: ctx.orgId,
        branchId,
        type: OUTBOX_BRANCH_SETTINGS_UPDATED,
        aggregateId: branchId,
        payload: { branchId },
      });

      return mapBranchRow(updated);
    });

    if (body.isActive === false) {
      // Sockets on a deactivated branch must re-handshake, which now fails.
      this.realtimeKick.disconnectBranch(branchId);
    }
    if (body.isActive !== undefined) {
      await this.billing.syncBranchQuantity(ctx.orgId);
    }
    return branch;
  }

  private async assertNoOpenWorkOfType(
    tx: DrizzleTx,
    branchId: string,
    type: 'dine_in' | 'takeaway',
  ) {
    const openOrders = await this.repo.countOpenOrdersOfType(tx, branchId, type);
    if (openOrders > 0) {
      throw new BusinessRuleError(
        'ORDER_TYPE_HAS_OPEN_ORDERS',
        'Finish or cancel the open orders of this type before turning it off',
        { type, openOrders },
      );
    }
    if (type === 'dine_in') {
      const openBills = await this.repo.countOpenBills(tx, branchId);
      if (openBills > 0) {
        throw new BusinessRuleError(
          'ORDER_TYPE_HAS_OPEN_BILLS',
          'Close the open table bills before turning dine-in off',
          { type, openBills },
        );
      }
    }
  }

  private async assertBranchCurrencyMatchesOrg(
    tx: DrizzleTx,
    orgId: string,
    currency: string,
  ): Promise<void> {
    const org = await this.orgSettings.getCatalogSettings(tx, orgId);
    if (currency !== org.defaultCurrency) {
      throw new BusinessRuleError(
        'BRANCH_CURRENCY_MISMATCH',
        'Branch currency must match the organization default currency',
        { branchCurrency: currency, orgCurrency: org.defaultCurrency },
      );
    }
  }
}
