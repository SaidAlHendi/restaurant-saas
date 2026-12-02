import { Inject, Injectable, forwardRef, type OnModuleInit } from '@nestjs/common';
import * as argon2 from 'argon2';
import type { Request, Response } from 'express';

import {
  AppError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../../core/errors/app-errors';
import { CLOCK, type Clock } from '../../core/clock/clock.tokens';
import { JwtAccessService } from '../../core/auth/jwt.service';
import { RefreshTokenService } from '../../core/auth/refresh-token.service';
import { DRIZZLE, type DrizzleDb } from '../../core/db/db.module';
import { setOrgLocal } from '../../core/db/with-org';
import { withUser } from '../../core/db/with-user';
import { newUuidV7 } from '../../lib/uuid';
import { isPgUniqueViolation } from '../../lib/pg-errors';
import { slugifyBase, slugWithSuffix } from '../../lib/slug';
import type {
  AcceptInviteBody,
  DevicePinLoginBody,
  DevicePinUsersBody,
  DevicePinUsersResponse,
  LoginBody,
  PairPosDeviceBody,
  PairPosDeviceResponse,
  PinLoginBody,
  PinUserListItem,
  SignupBody,
  SwitchOrgBody,
  SystemRoleKey,
} from '@app/shared';
import type { RequestContext } from '../../core/context/request-context';
import { generateInviteToken, hashInviteToken } from '../../lib/invite-token';

import { LOGIN_INVALID_MESSAGE, SYSTEM_OWNER_ROLE_ID } from './constants';
import { IdentityRepository } from './identity.repository';
import { IdentityService } from './identity.service';
import { EntitlementsService } from '../billing/entitlements.service';
import { SubscriptionService } from '../billing/subscription.service';
import { assertOrgActive, isOrgBlocked, orgBlockedError } from '../tenancy/org-status';
import { assertUsersPerBranchSeats, branchesForNewMember } from '../tenancy/staff-seat-enforcement';
import { TenancyRepository } from '../tenancy/tenancy.repository';

type Tx = Parameters<Parameters<DrizzleDb['transaction']>[0]>[0];

@Injectable()
export class AuthService implements OnModuleInit {
  private timingMitigationPasswordHash = '';

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDb,
    private readonly identityRepo: IdentityRepository,
    @Inject(forwardRef(() => IdentityService))
    private readonly identity: IdentityService,
    private readonly tenancyRepo: TenancyRepository,
    private readonly subscriptions: SubscriptionService,
    private readonly entitlements: EntitlementsService,
    private readonly jwt: JwtAccessService,
    private readonly refreshTokens: RefreshTokenService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.ensureTimingMitigationHash();
  }

  private async ensureTimingMitigationHash(): Promise<string> {
    if (this.timingMitigationPasswordHash.length === 0) {
      this.timingMitigationPasswordHash = await argon2.hash('local-timing-mitigation-v1', {
        type: argon2.argon2id,
      });
    }
    return this.timingMitigationPasswordHash;
  }

  async signup(body: SignupBody, req: Request, res: Response) {
    const email = body.email.toLowerCase();
    const passwordHash = await argon2.hash(body.password, { type: argon2.argon2id });

    const userId = newUuidV7();
    const newOrgId = newUuidV7();
    const branchId = newUuidV7();
    const membershipId = newUuidV7();
    const sessionId = newUuidV7();
    const familyId = newUuidV7();

    const baseSlug = slugifyBase(body.restaurantName) || 'restaurant';
    const branchBaseSlug = slugifyBase(body.restaurantName) || 'main';

    const result = await this.db.transaction(async (tx) => {
      const existing = await this.identityRepo.findUserByEmail(tx, email);
      if (existing) {
        throw new ValidationError('Email already registered', {}, 'EMAIL_TAKEN');
      }

      await this.identityRepo.insertUser(tx, {
        id: userId,
        email,
        passwordHash,
        name: body.name,
        locale: body.defaultLocale,
      });

      const org = await this.insertOrganizationUniqueSlug(tx, newOrgId, baseSlug, {
        name: body.restaurantName,
        country: body.country,
        defaultCurrency: body.currency,
        defaultLocale: body.defaultLocale,
        locales: [body.defaultLocale],
        status: 'active',
      });

      const branch = await this.insertBranchUniqueSlug(tx, newOrgId, branchId, branchBaseSlug, {
        name: body.restaurantName,
        timezone: body.timezone,
        currency: body.currency,
      });

      await tx.execute(setOrgLocal(newOrgId));
      await this.subscriptions.createTrialSubscription(tx, newOrgId);
      await this.tenancyRepo.insertMembership(tx, {
        id: membershipId,
        orgId: newOrgId,
        userId,
        roleId: SYSTEM_OWNER_ROLE_ID,
        allBranches: true,
        status: 'active',
      });

      const { accessToken } = await this.createSession(tx, {
        userId,
        orgId: newOrgId,
        sessionId,
        familyId,
        req,
        res,
      });

      return { accessToken, org, branch };
    });

    const user = await this.db.transaction(async (tx) =>
      this.identityRepo.findUserById(tx, userId),
    );
    if (!user) {
      throw new NotFoundError('User not found after signup');
    }

    return {
      accessToken: result.accessToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        locale: user.locale as 'ar' | 'en',
      },
      org: { id: result.org.id, name: result.org.name, slug: result.org.slug },
      branch: { id: result.branch.id, name: result.branch.name, slug: result.branch.slug },
    };
  }

  async login(body: LoginBody, req: Request, res: Response) {
    const email = body.email.toLowerCase();
    const user = await this.db.transaction(async (tx) =>
      this.identityRepo.findUserByEmail(tx, email),
    );
    const hashToVerify = user?.passwordHash ?? (await this.ensureTimingMitigationHash());
    const valid = await argon2.verify(hashToVerify, body.password);
    if (!user || !user.passwordHash || !valid) {
      throw new UnauthorizedError('INVALID_CREDENTIALS', LOGIN_INVALID_MESSAGE);
    }

    const orgId = await this.resolveLoginOrgId(user.id, user.lastOrgId);
    const sessionId = newUuidV7();
    const familyId = newUuidV7();

    const accessToken = await this.db.transaction(async (tx) => {
      await this.identityRepo.updateUserLastLogin(tx, user.id);
      const { accessToken: token } = await this.createSession(tx, {
        userId: user.id,
        orgId,
        sessionId,
        familyId,
        req,
        res,
      });
      return token;
    });

    const org = await this.db.transaction(async (tx) => {
      await tx.execute(setOrgLocal(orgId));
      return this.tenancyRepo.findOrganizationById(tx, orgId);
    });
    if (!org) {
      throw new NotFoundError('Organization not found');
    }

    return {
      accessToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        locale: user.locale as 'ar' | 'en',
      },
      org: { id: org.id, name: org.name, slug: org.slug },
    };
  }

  async refresh(req: Request, res: Response) {
    const raw = this.refreshTokens.readRawFromRequest(req);
    if (!raw) {
      this.refreshTokens.clearCookie(res);
      throw new UnauthorizedError('REFRESH_MISSING', 'Refresh token required');
    }
    const hash = this.refreshTokens.hashToken(raw);
    const session = await this.db.transaction(async (tx) =>
      this.identityRepo.findSessionByHash(tx, hash),
    );
    // Check rotation before revocation: a rotated token also has revokedAt set,
    // so checking revokedAt first would hide reuse of a stolen token.
    if (session?.replacedBy) {
      await this.db.transaction(async (tx) =>
        this.identityRepo.revokeSessionFamily(tx, session.familyId),
      );
      this.refreshTokens.clearCookie(res);
      throw new UnauthorizedError('REFRESH_REUSE', 'Refresh token reuse detected');
    }
    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      this.refreshTokens.clearCookie(res);
      throw new UnauthorizedError('REFRESH_INVALID', 'Session expired');
    }

    const user = await this.db.transaction(async (tx) =>
      this.identityRepo.findUserById(tx, session.userId),
    );
    if (!user) {
      this.refreshTokens.clearCookie(res);
      throw new UnauthorizedError('REFRESH_INVALID', 'Session expired');
    }

    const orgId = await this.resolveRefreshOrgId(user.id, session.orgId, user.lastOrgId);
    // A suspended or cancelled restaurant gets no new access token. The session and cookie stay, so
    // staff can refresh again once the restaurant is reactivated.
    const refreshOrg = await this.db.transaction(async (tx) => {
      await tx.execute(setOrgLocal(orgId));
      return this.tenancyRepo.findOrganizationById(tx, orgId);
    });
    if (refreshOrg) assertOrgActive(refreshOrg.status);

    const newSessionId = newUuidV7();
    const newRaw = this.refreshTokens.generateRawToken();
    const newHash = this.refreshTokens.hashToken(newRaw);

    const rotated = await this.db.transaction(async (tx) =>
      this.identityRepo.rotateRefreshSession(tx, {
        currentSessionId: session.id,
        newSession: {
          id: newSessionId,
          userId: session.userId,
          orgId,
          tokenHash: newHash,
          familyId: session.familyId,
          expiresAt: this.refreshTokens.expiresAt(),
          userAgent: req.headers['user-agent']?.slice(0, 512),
          ip: req.ip,
        },
      }),
    );

    if (!rotated) {
      await this.db.transaction(async (tx) =>
        this.identityRepo.revokeSessionFamily(tx, session.familyId),
      );
      this.refreshTokens.clearCookie(res);
      throw new UnauthorizedError('REFRESH_REUSE', 'Refresh token reuse detected');
    }

    const accessToken = this.jwt.sign({ sub: user.id, org: orgId, sid: newSessionId });
    this.refreshTokens.setCookie(res, newRaw);
    return { accessToken };
  }

  async logout(req: Request, res: Response) {
    const raw = this.refreshTokens.readRawFromRequest(req);
    if (raw) {
      const hash = this.refreshTokens.hashToken(raw);
      await this.db.transaction(async (tx) => {
        const session = await this.identityRepo.findSessionByHash(tx, hash);
        if (session && !session.revokedAt) {
          await this.identityRepo.revokeSession(tx, session.id);
        }
      });
    }
    this.refreshTokens.clearCookie(res);
  }

  async switchOrg(
    userId: string,
    currentSessionId: string,
    body: SwitchOrgBody,
    req: Request,
    res: Response,
  ) {
    const membership = await this.db.transaction(async (tx) => {
      await tx.execute(setOrgLocal(body.orgId));
      return this.identityRepo.findMembershipForUserOrg(tx, userId, body.orgId);
    });
    if (!membership || membership.status !== 'active') {
      throw new ForbiddenError('Not a member of this organization');
    }
    const targetOrg = await this.db.transaction(async (tx) => {
      await tx.execute(setOrgLocal(body.orgId));
      return this.tenancyRepo.findOrganizationById(tx, body.orgId);
    });
    if (!targetOrg) {
      throw new NotFoundError('Organization not found');
    }
    assertOrgActive(targetOrg.status);

    const session = await this.db.transaction(async (tx) =>
      this.identityRepo.findSessionById(tx, currentSessionId),
    );
    if (
      !session ||
      session.userId !== userId ||
      session.revokedAt ||
      session.expiresAt < new Date()
    ) {
      throw new UnauthorizedError('SESSION_INVALID', 'Session is not active');
    }

    const newSessionId = newUuidV7();
    const newRaw = this.refreshTokens.generateRawToken();
    const newHash = this.refreshTokens.hashToken(newRaw);

    const rotated = await this.db.transaction(async (tx) => {
      await this.identityRepo.updateUserLastOrg(tx, userId, body.orgId);
      return this.identityRepo.rotateRefreshSession(tx, {
        currentSessionId: session.id,
        newSession: {
          id: newSessionId,
          userId,
          orgId: body.orgId,
          tokenHash: newHash,
          familyId: session.familyId,
          expiresAt: this.refreshTokens.expiresAt(),
          userAgent: req.headers['user-agent']?.slice(0, 512),
          ip: req.ip,
        },
      });
    });

    if (!rotated) {
      throw new UnauthorizedError('SESSION_INVALID', 'Session is not active');
    }

    const accessToken = this.jwt.sign({ sub: userId, org: body.orgId, sid: newSessionId });
    this.refreshTokens.setCookie(res, newRaw);

    const org = await this.db.transaction(async (tx) => {
      await tx.execute(setOrgLocal(body.orgId));
      return this.tenancyRepo.findOrganizationById(tx, body.orgId);
    });
    if (!org) {
      throw new NotFoundError('Organization not found');
    }

    return {
      accessToken,
      org: { id: org.id, name: org.name, slug: org.slug },
    };
  }

  private async insertOrganizationUniqueSlug(
    tx: Tx,
    orgId: string,
    baseSlug: string,
    row: Omit<Parameters<TenancyRepository['insertOrganization']>[1], 'id' | 'slug'>,
  ) {
    for (let suffix = 0; suffix <= 50; suffix += 1) {
      const slug = suffix === 0 ? baseSlug : slugWithSuffix(baseSlug, suffix);
      try {
        return await tx.transaction(async (sp) => {
          await sp.execute(setOrgLocal(orgId));
          return this.tenancyRepo.insertOrganization(sp, { ...row, id: orgId, slug });
        });
      } catch (err: unknown) {
        if (isPgUniqueViolation(err, 'organizations_slug_unique')) {
          continue;
        }
        throw err;
      }
    }
    throw new ValidationError('Could not allocate a unique organization slug');
  }

  private async insertBranchUniqueSlug(
    tx: Tx,
    orgId: string,
    branchId: string,
    baseSlug: string,
    row: Omit<Parameters<TenancyRepository['insertBranch']>[1], 'id' | 'slug' | 'orgId'>,
  ) {
    for (let suffix = 0; suffix <= 50; suffix += 1) {
      const slug = suffix === 0 ? baseSlug : slugWithSuffix(baseSlug, suffix);
      try {
        return await tx.transaction(async (sp) => {
          await sp.execute(setOrgLocal(orgId));
          return this.tenancyRepo.insertBranch(sp, { ...row, id: branchId, orgId, slug });
        });
      } catch (err: unknown) {
        if (isPgUniqueViolation(err, 'branches_org_slug_unique')) {
          continue;
        }
        throw err;
      }
    }
    throw new ValidationError('Could not allocate a unique branch slug');
  }

  private async createSession(
    tx: Tx,
    input: {
      userId: string;
      orgId: string;
      sessionId: string;
      familyId: string;
      req: Request;
      res: Response;
    },
  ) {
    const raw = this.refreshTokens.generateRawToken();
    const hash = this.refreshTokens.hashToken(raw);
    await this.identityRepo.insertSession(tx, {
      id: input.sessionId,
      userId: input.userId,
      orgId: input.orgId,
      tokenHash: hash,
      familyId: input.familyId,
      expiresAt: this.refreshTokens.expiresAt(),
      userAgent: input.req.headers['user-agent']?.slice(0, 512),
      ip: input.req.ip,
    });
    await this.identityRepo.updateUserLastOrg(tx, input.userId, input.orgId);
    const accessToken = this.jwt.sign({
      sub: input.userId,
      org: input.orgId,
      sid: input.sessionId,
    });
    this.refreshTokens.setCookie(input.res, raw);
    return { accessToken };
  }

  private async resolveRefreshOrgId(
    userId: string,
    sessionOrgId: string,
    lastOrgId: string | null,
  ): Promise<string> {
    const activeForSessionOrg = await this.db.transaction(async (tx) => {
      await tx.execute(setOrgLocal(sessionOrgId));
      const membership = await this.identityRepo.findMembershipForUserOrg(tx, userId, sessionOrgId);
      const org = await this.tenancyRepo.findOrganizationById(tx, sessionOrgId);
      return membership?.status === 'active' && org && !isOrgBlocked(org.status);
    });
    if (activeForSessionOrg) {
      return sessionOrgId;
    }
    return this.resolveLoginOrgId(userId, lastOrgId);
  }

  async previewInvite(rawToken: string) {
    const tokenHash = hashInviteToken(rawToken);
    const row = await this.db.transaction(async (tx) =>
      this.tenancyRepo.resolveInviteByTokenHash(tx, tokenHash),
    );
    if (!row) {
      throw new NotFoundError();
    }
    const expiresAt = row.inviteExpiresAt;
    if (expiresAt.getTime() <= this.clock.now().getTime()) {
      throw new AppError('INVITE_EXPIRED', 'Invite has expired', 410);
    }
    const user = await this.db.transaction(async (tx) => {
      await tx.execute(setOrgLocal(row.orgId));
      const membership = await this.tenancyRepo.findMembershipById(tx, row.membershipId);
      if (!membership) {
        return undefined;
      }
      return this.identityRepo.findUserById(tx, membership.userId);
    });
    return {
      orgName: row.orgName,
      email: row.email,
      roleKey: row.roleKey as SystemRoleKey,
      passwordRequired: !user?.passwordHash,
    };
  }

  async acceptInvite(body: AcceptInviteBody, req: Request, res: Response) {
    const tokenHash = hashInviteToken(body.token);
    const resolved = await this.db.transaction(async (tx) =>
      this.tenancyRepo.resolveInviteByTokenHash(tx, tokenHash),
    );
    if (!resolved) {
      throw new NotFoundError();
    }
    if (resolved.inviteExpiresAt.getTime() <= this.clock.now().getTime()) {
      throw new AppError('INVITE_EXPIRED', 'Invite has expired', 410);
    }

    const sessionId = newUuidV7();
    const familyId = newUuidV7();

    return this.db.transaction(async (tx) => {
      await tx.execute(setOrgLocal(resolved.orgId));
      const inviteOrg = await this.tenancyRepo.findOrganizationById(tx, resolved.orgId);
      if (!inviteOrg) {
        throw new NotFoundError();
      }
      assertOrgActive(inviteOrg.status);
      const membership = await this.tenancyRepo.findMembershipById(tx, resolved.membershipId);
      if (!membership || membership.status !== 'invited') {
        throw new NotFoundError();
      }
      const user = await this.identityRepo.findUserById(tx, membership.userId);
      if (!user) {
        throw new NotFoundError();
      }

      if (!user.passwordHash) {
        const name = body.name ?? user.name;
        const passwordHash = await argon2.hash(body.password, { type: argon2.argon2id });
        await this.identityRepo.updateUserProfile(tx, user.id, { name, passwordHash });
      } else {
        const valid = await argon2.verify(user.passwordHash, body.password);
        if (!valid) {
          throw new UnauthorizedError('INVALID_CREDENTIALS', LOGIN_INVALID_MESSAGE);
        }
      }

      const activeBranchIds = await this.tenancyRepo.listActiveBranchIds(tx, resolved.orgId);
      const branchIdsForInvite = membership.allBranches
        ? activeBranchIds
        : await this.tenancyRepo.listMembershipBranchIds(tx, membership.id);
      const seatBranches = branchesForNewMember(
        membership.allBranches,
        branchIdsForInvite,
        activeBranchIds,
      );
      await assertUsersPerBranchSeats(
        this.entitlements,
        this.tenancyRepo,
        tx,
        resolved.orgId,
        seatBranches,
        'already_reserved',
      );

      const activated = await this.tenancyRepo.activateInvitedMembership(
        tx,
        membership.id,
        tokenHash,
        this.clock.now(),
      );
      if (!activated) {
        throw new NotFoundError();
      }

      const { accessToken } = await this.createSession(tx, {
        userId: user.id,
        orgId: resolved.orgId,
        sessionId,
        familyId,
        req,
        res,
      });

      const org = await this.tenancyRepo.findOrganizationById(tx, resolved.orgId);
      if (!org) {
        throw new NotFoundError();
      }

      const refreshedUser = await this.identityRepo.findUserById(tx, user.id);
      if (!refreshedUser) {
        throw new NotFoundError();
      }

      return {
        accessToken,
        user: {
          id: refreshedUser.id,
          email: refreshedUser.email,
          name: refreshedUser.name,
          locale: refreshedUser.locale as 'ar' | 'en',
        },
        org: { id: org.id, name: org.name, slug: org.slug },
      };
    });
  }

  async pinLogin(ctx: RequestContext, body: PinLoginBody, req: Request, res: Response) {
    if (ctx.currentBranchId === undefined) {
      throw new ValidationError('X-Branch-Id header is required');
    }
    return this.pinLoginCore(
      {
        orgId: ctx.orgId,
        branchId: ctx.currentBranchId,
        membershipId: body.membershipId,
        pin: body.pin,
        revokeSessionId: ctx.sessionId,
      },
      req,
      res,
    );
  }

  /** Public: link a cashier device with the one-time code an owner or manager created. */
  async pairDevice(body: PairPosDeviceBody): Promise<PairPosDeviceResponse> {
    const key = generateInviteToken();
    const paired = await this.db.transaction(async (tx) =>
      this.tenancyRepo.pairPosDevice(tx, hashInviteToken(body.code), key.hash, this.clock.now()),
    );
    if (!paired) {
      throw new AppError('PAIRING_CODE_INVALID', 'Pairing code is invalid or has expired', 404);
    }
    const names = await this.deviceDisplayNames(paired.orgId, paired.branchId);
    return {
      deviceKey: key.raw,
      device: { id: paired.deviceId, name: paired.deviceName, ...names },
    };
  }

  /** Public: the staff who can sign in with a PIN on this linked device's branch. */
  async devicePinUsers(body: DevicePinUsersBody): Promise<DevicePinUsersResponse> {
    const device = await this.resolveDevice(body.deviceKey);
    const names = await this.deviceDisplayNames(device.orgId, device.branchId);
    const rows = await this.db.transaction(async (tx) => {
      await tx.execute(setOrgLocal(device.orgId));
      return this.tenancyRepo.listPinUsersForBranch(tx, device.branchId);
    });
    return {
      device: { id: device.deviceId, name: device.deviceName, ...names },
      items: rows.map((row) => ({
        membershipId: row.membership_id,
        name: row.name,
        roleKey: row.role_key as PinUserListItem['roleKey'],
      })),
    };
  }

  /** Public: PIN sign-in on a linked device, without an existing session. */
  async devicePinLogin(body: DevicePinLoginBody, req: Request, res: Response) {
    const device = await this.resolveDevice(body.deviceKey);
    return this.pinLoginCore(
      {
        orgId: device.orgId,
        branchId: device.branchId,
        membershipId: body.membershipId,
        pin: body.pin,
        deviceId: device.deviceId,
      },
      req,
      res,
    );
  }

  private async resolveDevice(deviceKey: string) {
    const device = await this.db.transaction(async (tx) =>
      this.tenancyRepo.resolvePosDevice(tx, hashInviteToken(deviceKey)),
    );
    if (!device) {
      throw new UnauthorizedError('DEVICE_INVALID', 'This device is not linked or was removed');
    }
    return device;
  }

  private async deviceDisplayNames(orgId: string, branchId: string) {
    return this.db.transaction(async (tx) => {
      await tx.execute(setOrgLocal(orgId));
      const org = await this.tenancyRepo.findOrganizationById(tx, orgId);
      const branch = await this.tenancyRepo.findBranchById(tx, branchId);
      if (!org || !branch) {
        throw new NotFoundError();
      }
      assertOrgActive(org.status);
      return { orgName: org.name, branchName: branch.name };
    });
  }

  private async pinLoginCore(
    input: {
      orgId: string;
      branchId: string;
      membershipId: string;
      pin: string;
      revokeSessionId?: string;
      deviceId?: string;
    },
    req: Request,
    res: Response,
  ) {
    const { orgId, branchId } = input;
    const sessionId = newUuidV7();
    const familyId = newUuidV7();

    return this.db.transaction(async (tx) => {
      await tx.execute(setOrgLocal(orgId));
      const org = await this.tenancyRepo.findOrganizationById(tx, orgId);
      if (!org) {
        throw new NotFoundError();
      }
      assertOrgActive(org.status);
      await this.identity.verifyMembershipPin(tx, orgId, branchId, input.membershipId, input.pin);

      const target = await this.tenancyRepo.findMembershipWithUserRole(tx, input.membershipId);
      if (!target) {
        throw new NotFoundError();
      }
      const user = await this.identityRepo.findUserById(tx, target.user.id);
      if (!user) {
        throw new NotFoundError();
      }

      if (input.revokeSessionId !== undefined) {
        await this.identityRepo.revokeSession(tx, input.revokeSessionId);
      }

      const { accessToken } = await this.createSession(tx, {
        userId: user.id,
        orgId,
        sessionId,
        familyId,
        req,
        res,
      });

      await this.identityRepo.updateUserLastLogin(tx, user.id);
      if (input.deviceId !== undefined) {
        await this.tenancyRepo.touchPosDevice(tx, input.deviceId, this.clock.now());
      }

      return {
        accessToken,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          locale: user.locale as 'ar' | 'en',
        },
        org: { id: org.id, name: org.name, slug: org.slug },
      };
    });
  }

  private async resolveLoginOrgId(userId: string, lastOrgId: string | null): Promise<string> {
    return withUser(this.db, userId, async (tx) => {
      const memberships = await this.identityRepo.listActiveMembershipsForUser(tx, userId);
      if (memberships.length === 0) {
        throw new ForbiddenError('No active organization membership', {}, 'NO_ACTIVE_MEMBERSHIP');
      }
      // Prefer orgs that are not suspended/cancelled; if every org is blocked, say so clearly.
      const usable = memberships.filter((m) => !isOrgBlocked(m.org.status));
      if (usable.length === 0) {
        const lastBlocked = memberships.find((m) => m.org.id === lastOrgId) ?? memberships[0];
        throw orgBlockedError(lastBlocked?.org.status ?? 'suspended');
      }
      if (lastOrgId) {
        const still = usable.find((m) => m.org.id === lastOrgId);
        if (still) {
          return lastOrgId;
        }
      }
      const first = usable[0];
      if (!first) {
        throw new ForbiddenError('No active organization membership', {}, 'NO_ACTIVE_MEMBERSHIP');
      }
      return first.org.id;
    });
  }
}
