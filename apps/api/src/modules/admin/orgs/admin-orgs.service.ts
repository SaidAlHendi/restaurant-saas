import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, ilike, inArray, or, type SQL } from 'drizzle-orm';
import { ADMIN_GRANT_PLAN_KEYS } from '@app/shared';
import type {
  AdminOrgActivateInput,
  AdminOrgActivateResult,
  AdminOrgDetail,
  AdminOrgStatus,
  AdminOrgStatusInput,
  AdminOrgListItem,
  AdminOrgListQuery,
  AdminOrgListResponse,
} from '@app/shared';

import { ADMIN_DRIZZLE, type AdminDrizzleDb } from '../../../core/db/admin-db.tokens';
import { plans, subscriptions } from '../../../core/db/schema/billing';
import { branches, memberships, organizations, roles } from '../../../core/db/schema/tenancy';
import { users } from '../../../core/db/schema/identity';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../../core/errors/app-errors';
import type { AdminContext } from '../admin-context';
import { WithAdminService } from '../with-admin.service';
import { loadOrgDetails } from './admin-org-details.queries';

/** Escapes LIKE wildcards so a search for "50%" does not match everything. */
function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

type OrgRow = typeof organizations.$inferSelect;

/** Cross-tenant queries and status changes on the admin pool (app_admin, BYPASSRLS). */
@Injectable()
export class AdminOrgsService {
  constructor(
    @Inject(ADMIN_DRIZZLE) private readonly db: AdminDrizzleDb,
    private readonly withAdmin: WithAdminService,
  ) {}

  async list(query: AdminOrgListQuery): Promise<AdminOrgListResponse> {
    const conditions: SQL[] = [];
    if (query.status) conditions.push(eq(organizations.status, query.status));
    if (query.q) {
      const pattern = likePattern(query.q);
      const match = or(ilike(organizations.name, pattern), ilike(organizations.slug, pattern));
      if (match) conditions.push(match);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [totalRow] = await this.db.select({ total: count() }).from(organizations).where(where);
    const rows = await this.db
      .select()
      .from(organizations)
      .where(where)
      .orderBy(desc(organizations.createdAt), desc(organizations.id))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize);

    const items = await this.toListItems(rows);
    return { items, page: query.page, pageSize: query.pageSize, total: totalRow?.total ?? 0 };
  }

  async get(id: string): Promise<AdminOrgDetail> {
    const [org] = await this.db
      .select()
      .from(organizations)
      .where(eq(organizations.id, id))
      .limit(1);
    if (!org) throw new NotFoundError('Restaurant not found');

    const [item] = await this.toListItems([org]);
    const [subscription] = await this.db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.orgId, id))
      .limit(1);
    const grantablePlans = (
      await this.db
        .select({ key: plans.key, name: plans.name, currency: plans.currency })
        .from(plans)
        .where(inArray(plans.key, [...ADMIN_GRANT_PLAN_KEYS]))
        .orderBy(plans.sortOrder)
    ).map((p) => ({
      key: p.key as (typeof ADMIN_GRANT_PLAN_KEYS)[number],
      name: p.name,
      currency: p.currency,
    }));
    const details = await loadOrgDetails(this.db, id);

    return {
      ...(item as AdminOrgListItem),
      defaultCurrency: org.defaultCurrency,
      defaultLocale: org.defaultLocale,
      locales: org.locales,
      memberCount: details.team.length,
      displayCurrency: org.displayCurrency,
      exchangeRate: org.exchangeRate,
      subscription: subscription
        ? {
            status: subscription.status,
            provider: subscription.provider,
            branchQuantity: subscription.branchQuantity,
            trialEndsAt: subscription.trialEndsAt?.toISOString() ?? null,
            currentPeriodEnd: subscription.currentPeriodEnd?.toISOString() ?? null,
            canceledAt: subscription.canceledAt?.toISOString() ?? null,
            manualPaid: subscription.manualPaid,
            manualAmountMinor: subscription.manualAmountMinor,
            manualNote: subscription.manualNote,
          }
        : null,
      grantablePlans,
      ...details,
    };
  }

  /**
   * Suspends a restaurant (from trial, active or past_due) or reactivates it (from suspended).
   * The status before a suspension is not stored, so reactivating rebuilds it from the subscription:
   * past_due stays past_due, everything else becomes active. Cancelled restaurants are locked.
   * Does not touch the subscription or Paddle: billing keeps running while suspended.
   */
  async setStatus(
    id: string,
    input: AdminOrgStatusInput,
    actor: AdminContext,
  ): Promise<AdminOrgDetail> {
    await this.withAdmin.withAdmin(
      actor,
      (change: { from: AdminOrgStatus; to: AdminOrgStatus }) => ({
        action: change.to === 'suspended' ? 'org.suspend' : 'org.reactivate',
        targetType: 'organization',
        targetId: id,
        orgId: id,
        payload: { from: change.from, to: change.to, reason: input.reason },
      }),
      async (tx) => {
        const [current] = await tx
          .select({ status: organizations.status })
          .from(organizations)
          .where(eq(organizations.id, id))
          .limit(1);
        if (!current) throw new NotFoundError('Restaurant not found');
        const from = current.status;
        if (from === 'cancelled') {
          throw new BusinessRuleError(
            'ADMIN_ORG_STATUS_LOCKED',
            'A cancelled restaurant cannot be changed here',
            { status: from },
          );
        }
        const suspending = input.status === 'suspended';
        if (suspending ? from === 'suspended' : from !== 'suspended') {
          throw new ConflictError(
            suspending ? 'The restaurant is already suspended' : 'The restaurant is not suspended',
            { status: from },
            'ADMIN_ORG_STATUS_UNCHANGED',
          );
        }
        let to: AdminOrgStatus = 'suspended';
        if (!suspending) {
          const [sub] = await tx
            .select({ status: subscriptions.status })
            .from(subscriptions)
            .where(eq(subscriptions.orgId, id))
            .limit(1);
          to = sub?.status === 'past_due' ? 'past_due' : 'active';
        }
        // Conditional update: of two admins racing, the second finds the status already changed.
        const updated = await tx
          .update(organizations)
          .set({ status: to })
          .where(and(eq(organizations.id, id), eq(organizations.status, from)))
          .returning({ id: organizations.id });
        if (updated.length === 0) {
          throw new ConflictError(
            'The restaurant status just changed, reload and try again',
            {},
            'ADMIN_ORG_STATUS_UNCHANGED',
          );
        }
        return { from, to };
      },
    );
    return this.get(id);
  }

  /**
   * Manual activation for restaurants that pay outside Paddle (bank transfer, cash): puts the
   * subscription on the chosen plan as `active` with no provider until `until`. After that date the
   * effective plan falls back to free. Subscriptions managed by Paddle are left alone. Each call
   * replaces the earlier payment record; the history stays in the audit log.
   */
  activate(
    id: string,
    input: AdminOrgActivateInput,
    actor: AdminContext,
  ): Promise<AdminOrgActivateResult> {
    const until = new Date(input.until);
    if (until.getTime() <= Date.now()) {
      throw new ConflictError('The end date must be in the future', {}, 'ACTIVATION_DATE_INVALID');
    }
    return this.withAdmin.withAdmin(
      actor,
      {
        action: 'org.activate',
        targetType: 'organization',
        targetId: id,
        orgId: id,
        payload: {
          planKey: input.planKey,
          until: until.toISOString(),
          paid: input.paid,
          amountMinor: input.paid ? (input.amountMinor ?? 0) : 0,
          note: input.note ?? null,
        },
      },
      async (tx) => {
        const [org] = await tx
          .select({ status: organizations.status })
          .from(organizations)
          .where(eq(organizations.id, id))
          .limit(1);
        if (!org) throw new NotFoundError('Restaurant not found');
        const [plan] = await tx
          .select({ id: plans.id })
          .from(plans)
          .where(eq(plans.key, input.planKey))
          .limit(1);
        if (!plan) throw new NotFoundError('Plan not found');
        const [sub] = await tx
          .select({ provider: subscriptions.provider })
          .from(subscriptions)
          .where(eq(subscriptions.orgId, id))
          .limit(1);
        if (!sub) throw new NotFoundError('Restaurant has no subscription');
        if (sub.provider !== null) {
          throw new ConflictError(
            'This restaurant is billed through Paddle and cannot be activated by hand',
            {},
            'SUBSCRIPTION_MANAGED_BY_PROVIDER',
          );
        }
        await tx
          .update(subscriptions)
          .set({
            planId: plan.id,
            status: 'active',
            trialEndsAt: null,
            currentPeriodEnd: until,
            manualPaid: input.paid,
            manualAmountMinor: input.paid ? (input.amountMinor ?? 0) : 0,
            manualNote: input.note ? input.note : null,
            updatedAt: new Date(),
          })
          .where(eq(subscriptions.orgId, id));
        return { id, planKey: input.planKey, currentPeriodEnd: until.toISOString() };
      },
    );
  }

  /** Adds plan, owner and branch count to a page of organizations with three batched queries. */
  private async toListItems(rows: OrgRow[]): Promise<AdminOrgListItem[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);

    const planRows = await this.db
      .select({ orgId: subscriptions.orgId, key: plans.key, name: plans.name })
      .from(subscriptions)
      .innerJoin(plans, eq(plans.id, subscriptions.planId))
      .where(inArray(subscriptions.orgId, ids));
    const ownerRows = await this.db
      .selectDistinctOn([memberships.orgId], {
        orgId: memberships.orgId,
        name: users.name,
        email: users.email,
      })
      .from(memberships)
      .innerJoin(roles, eq(roles.id, memberships.roleId))
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(inArray(memberships.orgId, ids), eq(roles.key, 'owner')))
      .orderBy(memberships.orgId, asc(memberships.createdAt));
    const branchRows = await this.db
      .select({ orgId: branches.orgId, total: count() })
      .from(branches)
      .where(inArray(branches.orgId, ids))
      .groupBy(branches.orgId);

    const planByOrg = new Map(planRows.map((r) => [r.orgId, r]));
    const ownerByOrg = new Map(ownerRows.map((r) => [r.orgId, r]));
    const branchesByOrg = new Map(branchRows.map((r) => [r.orgId, r.total]));

    return rows.map((org) => ({
      id: org.id,
      name: org.name,
      slug: org.slug,
      status: org.status,
      country: org.country,
      planKey: planByOrg.get(org.id)?.key ?? null,
      planName: planByOrg.get(org.id)?.name ?? null,
      ownerName: ownerByOrg.get(org.id)?.name ?? null,
      ownerEmail: ownerByOrg.get(org.id)?.email ?? null,
      branchCount: branchesByOrg.get(org.id) ?? 0,
      createdAt: org.createdAt.toISOString(),
    }));
  }
}
