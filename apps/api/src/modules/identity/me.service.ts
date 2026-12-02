import { Inject, Injectable } from '@nestjs/common';

import { NotFoundError } from '../../core/errors/app-errors';

import { DRIZZLE, type DrizzleDb } from '../../core/db/db.module';
import { withOrg } from '../../core/db/with-org';
import { withUser } from '../../core/db/with-user';
import type { RequestContext } from '../../core/context/request-context';
import { EntitlementsService } from '../billing/entitlements.service';
import { IdentityRepository } from './identity.repository';
import { OrgSettingsService } from '../tenancy/org-settings.service';
import { TenancyRepository } from '../tenancy/tenancy.repository';

@Injectable()
export class MeService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDb,
    private readonly identityRepo: IdentityRepository,
    private readonly tenancyRepo: TenancyRepository,
    private readonly orgSettings: OrgSettingsService,
    private readonly entitlements: EntitlementsService,
  ) {}

  async getMe(ctx: RequestContext) {
    const user = await this.db.transaction(async (tx) =>
      this.identityRepo.findUserById(tx, ctx.userId),
    );

    const org = await withOrg(this.db, ctx.orgId, async (tx) =>
      this.tenancyRepo.findOrganizationById(tx, ctx.orgId),
    );

    const { role, branches, allBranches } = await withOrg(this.db, ctx.orgId, async (tx) => {
      const membership = await this.identityRepo.findMembershipForUserOrg(
        tx,
        ctx.userId,
        ctx.orgId,
      );
      const roleRow = membership
        ? await this.tenancyRepo.findRoleById(tx, membership.roleId)
        : undefined;
      const branchRows = await this.tenancyRepo.listBranches(tx, ctx.orgId);
      const activeBranches = branchRows.filter((b) => b.isActive);
      const visible = membership?.allBranches
        ? activeBranches
        : activeBranches.filter((b) => ctx.branchIds.includes(b.id));
      return {
        role: roleRow,
        branches: visible,
        allBranches: membership?.allBranches ?? false,
      };
    });

    const orgs = await withUser(this.db, ctx.userId, async (tx) => {
      const rows = await this.identityRepo.listActiveMembershipsForUser(tx, ctx.userId);
      return rows.map((r) => ({ id: r.org.id, name: r.org.name, slug: r.org.slug }));
    });

    if (!user || !org || !role) {
      throw new NotFoundError('Authenticated user context is incomplete');
    }

    const entitlements = await this.entitlements.getEntitlements(ctx.orgId);

    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        locale: user.locale as 'ar' | 'en',
      },
      org: {
        id: org.id,
        name: org.name,
        slug: org.slug,
        defaultLocale: org.defaultLocale,
        locales: org.locales,
        defaultCurrency: org.defaultCurrency,
        logoUrl: this.orgSettings.logoUrlForOrg(org.logoKey),
      },
      role: {
        id: role.id,
        key: role.key,
        name: role.name,
      },
      permissions: ctx.permissions,
      branches: branches.map((b) => ({
        id: b.id,
        name: b.name,
        slug: b.slug,
        isActive: b.isActive,
        supportsDineIn: b.supportsDineIn,
        supportsTakeaway: b.supportsTakeaway,
      })),
      orgs,
      allBranches,
      currentBranchId: ctx.currentBranchId ?? null,
      entitlements,
    };
  }
}
