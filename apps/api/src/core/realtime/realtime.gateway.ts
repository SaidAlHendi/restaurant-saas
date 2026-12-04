import { Inject, Logger } from '@nestjs/common';
import { publicDisplayTokenSchema } from '@app/shared';
import { sql } from 'drizzle-orm';
import { WebSocketGateway, type OnGatewayInit } from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';

import { ENV, type Env } from '../../config/config.module';
import { JwtAccessService } from '../auth/jwt.service';
import { ForbiddenError, UnauthorizedError, ValidationError } from '../errors/app-errors';
import { captureJobError } from '../observability/sentry';
import { DRIZZLE, type DrizzleDb } from '../db/db.module';
import { AuthContextService } from '../../modules/identity/auth-context.service';

import { branchRoom, displayRoom, orgRoom, userRoom } from './realtime-rooms';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const JWT_ERROR_NAMES = new Set(['JsonWebTokenError', 'TokenExpiredError', 'NotBeforeError']);

function authField(auth: unknown, key: string): unknown {
  if (typeof auth !== 'object' || auth === null) {
    return undefined;
  }
  return Reflect.get(auth, key);
}

@WebSocketGateway({ namespace: '/rt' })
export class RealtimeGateway implements OnGatewayInit {
  private readonly logger = new Logger(RealtimeGateway.name);

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly jwt: JwtAccessService,
    private readonly authContext: AuthContextService,
    @Inject(DRIZZLE) private readonly db: DrizzleDb,
  ) {}

  afterInit(server: Server): void {
    server.use((socket, next) => {
      void this.authenticateHandshake(socket)
        .then(() => {
          next();
        })
        .catch((err: unknown) => {
          next(this.toConnectError(err));
        });
    });
  }

  private async authenticateHandshake(socket: Socket): Promise<void> {
    this.assertOriginAllowed(socket);

    const handshakeAuth: unknown = socket.handshake.auth;
    const displayTokenRaw = authField(handshakeAuth, 'displayToken');
    if (typeof displayTokenRaw === 'string') {
      await this.authenticateDisplay(socket, displayTokenRaw);
      return;
    }
    const tokenRaw = authField(handshakeAuth, 'token');
    const branchIdRaw = authField(handshakeAuth, 'branchId');
    if (typeof tokenRaw !== 'string' || tokenRaw.length === 0) {
      throw new UnauthorizedError('UNAUTHORIZED', 'Missing access token');
    }
    if (typeof branchIdRaw !== 'string' || !UUID_RE.test(branchIdRaw)) {
      throw new ValidationError('Invalid branchId');
    }

    const payload = this.jwt.verify(tokenRaw);
    const ctx = await this.authContext.buildFromAccessToken(payload, undefined);

    if (!ctx.permissions.includes('orders.read')) {
      throw new ForbiddenError('Insufficient permission', {}, 'FORBIDDEN');
    }
    if (!ctx.branchIds.includes(branchIdRaw)) {
      throw new ForbiddenError('Branch is not in scope', {}, 'FORBIDDEN');
    }

    await socket.join([branchRoom(branchIdRaw), userRoom(ctx.userId), orgRoom(ctx.orgId)]);
    this.disconnectAtTokenExpiry(socket, payload);
  }

  /**
   * The customer Ready screen has no account: the secret address of the branch is its credential.
   * It joins only the branch's display room (and the org room, so a suspension drops it too).
   */
  private async authenticateDisplay(socket: Socket, token: string): Promise<void> {
    if (!publicDisplayTokenSchema.safeParse(token).success) {
      throw new UnauthorizedError('UNAUTHORIZED', 'Invalid display address');
    }
    const result = await this.db.execute(
      sql`SELECT org_id, branch_id, org_status FROM public.public_resolve_display(${token})`,
    );
    const row = result.rows[0] as
      { org_id: string; branch_id: string; org_status: string } | undefined;
    if (!row || row.org_status === 'cancelled' || row.org_status === 'suspended') {
      throw new UnauthorizedError('UNAUTHORIZED', 'Invalid display address');
    }
    await socket.join([displayRoom(row.branch_id), orgRoom(row.org_id)]);
  }

  /**
   * Access is only checked at handshake, so drop the socket when its access token expires.
   * The client reconnects with a refreshed token, which fails once the session is revoked.
   */
  private disconnectAtTokenExpiry(socket: Socket, payload: unknown): void {
    const exp = authField(payload, 'exp');
    if (typeof exp !== 'number') {
      return;
    }
    const ms = Math.max(0, exp * 1000 - Date.now());
    const timer = setTimeout(() => {
      socket.disconnect(true);
    }, ms);
    timer.unref();
    socket.once('disconnect', () => {
      clearTimeout(timer);
    });
  }

  private assertOriginAllowed(socket: Socket): void {
    const raw = this.env.CORS_ORIGINS;
    if (raw === undefined || raw.length === 0) {
      return;
    }
    const allowed = raw.split(',').map((entry) => entry.trim());
    const origin = socket.handshake.headers.origin;
    if (typeof origin === 'string' && !allowed.includes(origin)) {
      throw new ForbiddenError('Origin not allowed', {}, 'FORBIDDEN');
    }
  }

  private toConnectError(err: unknown): Error {
    if (err instanceof UnauthorizedError) {
      return new Error('UNAUTHORIZED');
    }
    if (err instanceof ForbiddenError) {
      return new Error('FORBIDDEN');
    }
    if (err instanceof ValidationError) {
      return new Error('UNAUTHORIZED');
    }
    this.logger.warn(
      { err: err instanceof Error ? err.message : String(err) },
      'socket auth failed',
    );
    // A bad or expired token is routine; anything else (database down, a bug) is not.
    if (!(err instanceof Error && JWT_ERROR_NAMES.has(err.name))) {
      captureJobError(err, 'realtime-gateway');
    }
    return new Error('UNAUTHORIZED');
  }
}
