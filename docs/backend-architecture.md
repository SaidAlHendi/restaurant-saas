# Backend architecture (`apps/api`)

NestJS + TypeScript (strict) + Drizzle ORM + PostgreSQL + Redis + Socket.io (`@nestjs/websockets`).
Default Express adapter. One codebase, two entry points:
`main.ts` (HTTP API + Socket.io gateway) and `worker.ts` (outbox publisher, jobs, aggregates).
Early production can run both in one process with `APP_ROLE=all`.

## Folder structure
```
apps/api/
  src/
    main.ts                   # NestFactory.create(AppModule, { rawBody: true }) — HTTP + gateway (Paddle webhooks)
    worker.ts                 # NestFactory.createApplicationContext(WorkerModule)
    app.module.ts             # imports CoreModule + feature modules
    worker.module.ts
    config/
      env.ts                  # Zod-validated env; the only place that reads process.env
      config.module.ts
    core/                     # cross-cutting, global providers
      db/
        db.module.ts          # provides DRIZZLE (app_user pool + drizzle instance)
        worker-db.module.ts   # WORKER_DRIZZLE (app_worker pool) — WorkerModule / outbox publisher only
        with-org.ts           # withOrg(orgId, tx => ...): transaction + SET LOCAL app.org_id
        schema/               # one file per module: identity.ts, tenancy.ts, catalog.ts, ordering.ts, billing.ts, reporting.ts, infra.ts
      auth/
        jwt.strategy.ts, device.strategy.ts, staff-session.service.ts
        auth.guard.ts         # resolves user / device / staff PIN session
      context/
        request-context.ts    # RequestContext { orgId, membershipId, branchIds, permissions, deviceId, userId }
        context.decorator.ts  # @Ctx() param decorator
      permissions/
        require-permission.decorator.ts   # @RequirePermission('orders.cancel')
        require-feature.decorator.ts      # @RequireFeature('reports.advanced') — plan entitlement
        permissions.guard.ts              # checks permission + branch scope + entitlement
      errors/
        app-errors.ts         # NotFoundError, ForbiddenError, ConflictError, BusinessRuleError(code), ValidationError
        http-exception.filter.ts  # maps errors to the JSON shape in api-conventions.md
      validation/
        zod-validation.pipe.ts    # (nestjs-zod) DTOs created from @app/shared schemas
      logging/                # nestjs-pino config, redaction
      realtime/
        realtime.gateway.ts   # Socket.io: auth on handshake, joins branch:{id} rooms
        realtime.module.ts
      outbox/
        outbox.service.ts     # write(tx, event) — used by services inside their transaction
        outbox-publisher.service.ts  # SKIP LOCKED claim + EventPublisher + mark published / failed
        event-publisher.ts      # EventPublisher interface; SocketIoRedisEventPublisher (@socket.io/redis-emitter, default Redis key `socket.io`)
        outbox-publisher.module.ts   # WorkerDbModule + Redis; no app_user outbox reads
    modules/
      <module>/
        <module>.module.ts
        <module>.controller.ts    # HTTP only: DTO validation, guards/decorators, call service, map response
        <module>.service.ts       # business logic + transactions; the module's public API (exported provider)
        <module>.repository.ts    # all Drizzle queries for this module's tables; every method takes tx
        <module>.events.ts        # event names + payload types this module publishes
        dto/                      # createZodDto(...) wrappers around @app/shared schemas
        <module>.service.spec.ts  # unit tests (pure logic)
      identity/ tenancy/ catalog/ ordering/ kitchen/ reporting/ billing/ notifications/ admin/ public-menu/
    jobs/                      # imported only by WorkerModule
      outbox-publisher.job.ts  # interval (OUTBOX_PUBLISHER_INTERVAL_MS) -> OutboxPublisherService
      push-sender.job.ts       # drains the push lane of the outbox; hourly subscription cleanup
      aggregate-sales.job.ts   # recompute daily/hourly aggregates per (branch, business_date)
      queue.module.ts          # pg-boss to start (swappable for @nestjs/bullmq)
    lib/                       # pure helpers, no Nest/DB: money.ts, business-date.ts, uuid.ts (v7)
  drizzle/                     # generated migrations + hand-written RLS SQL
  test/
    jest-e2e.config.ts
    setup.ts                   # migrate postgres-test once, truncate between files
    factories.ts               # createOrg(), createBranch(), createMember(role), createProduct(), createOrder()
    http.ts                    # supertest helpers: asOwner(org), asCashier(branch), asDevice(...)
    <module>.e2e-spec.ts
```

## Layering rules
- Request flow: controller → guards (auth, permission, feature) → service → repository → DB.
- Controllers contain no business logic and no queries. Services never touch `Request`/`Response`.
- A service method takes `(ctx: RequestContext, input)` and opens `withOrg(ctx.orgId, tx => ...)`,
  or takes a `tx` when another service calls it inside one transaction.
- A module exports only its service. Other modules inject that service; they never import another
  module's repository or write to its tables. Only `reporting` may read other modules' tables.
- Throw typed errors from `core/errors`; the global filter formats them. No `HttpException` in services.
- Use Nest DI for everything with state (db, redis, config). `lib/` stays pure and framework-free.

## Tenancy in code
- `RequestContext` is built only by the auth guard from a verified token, device token, or staff session.
- Every repository call on a tenant table runs inside `withOrg`, so RLS applies. The app DB role is not the
  table owner and has no `BYPASSRLS`; migrations run with a separate owner role.
- **`app_worker`** (see `infra/postgres/init/01-roles.sql`): separate login used only by `WorkerModule`
  (`DATABASE_WORKER_URL`). Can `SELECT`/`UPDATE` `outbox_events` via policy `outbox_events_worker`; cannot
  read tenant operational tables such as `orders`. API runtime (`app_user`) may `INSERT` outbox rows in the
  same transaction as order writes but cannot read or update them. For Web Push it also reaches
  `push_subscriptions` (select, set `notified_at`, delete) and two functions: `push_order_context`
  (status, token and numbers of one order) and `push_purge_finished`.
- `public-menu` module resolves `orgId` from the slug, read-only, no auth; responses are cacheable.
- **Platform admin plane (`/v1/admin/*`, `modules/admin`)** is a separate identity plane, not a tenant role:
  - Own tables `admin_users`, `admin_sessions`, `audit_logs` (no RLS; `app_user` and `app_worker` have no
    access). Own JWT (`JWT_ADMIN_SECRET`, `aud: "admin"`, 10m), own refresh cookie `admin_rt` scoped to
    `Path=/v1/admin/auth`. Admin routes are `@Public()` to the tenant `AuthGuard` and use `AdminAuthGuard`
    plus `@RequireAdminRole('support' | 'billing' | 'super')` (support < billing < super). The guard re-reads
    the admin and session from the DB on every request, so deactivation is immediate.
  - **`app_admin`** DB role (`DATABASE_ADMIN_URL`, second pool, `AdminDbModule`): `BYPASSRLS`, SELECT on most
    tables (no `users.password_hash`), UPDATE only on `organizations.status` and subscription override columns,
    INSERT-only on `audit_logs`, no DELETE. On `categories`, `products`, `tables` and `pos_devices` it has
    column-level SELECT only (migration 0030; no QR tokens, pairing codes or device keys). `AdminDatabaseRoleValidator` refuses to start if the role is wrong.
    The role is created outside migrations (`01-roles.sql` locally/CI; production deploy notes) and migration
    0013 grants to it if it exists, so create the role before running `db:migrate`.
  - Every mutating admin endpoint goes through `WithAdminService.withAdmin(actor, audit, fn)`, which writes the
    `audit_logs` row in the same transaction as the change.
  - First admin: `ADMIN_PASSWORD=... pnpm --filter @app/api admin:create --email you@example.com --role super`
    (runs as `app_owner`, never part of seed data).
- Tenant auth rejects organizations with status `suspended` or `cancelled` (`ORG_SUSPENDED` / `ORG_CANCELLED`,
  HTTP 403) on login, refresh, switch-org, accept-invite and every authenticated request (access-token
  path: `AuthContextService.buildFromAccessToken`, so an already issued token stops at the next request).
  `apps/web` shows a full-page notice (`AccountBlockedNotice`) when it sees these codes.
- `PATCH /v1/admin/orgs/:id/status` (`super` only), body `{ status: 'suspended' | 'active', reason }` (reason 3-500
  chars). Suspend works from trial, active and past_due; reactivate only from suspended (back to `past_due` if the
  subscription is past_due, else `active`). Same status or not suspended -> 409 `ADMIN_ORG_STATUS_UNCHANGED`;
  cancelled -> 422 `ADMIN_ORG_STATUS_LOCKED`. One transaction (`withAdmin`) with a conditional `UPDATE ... WHERE status = from`
  (two racing admins: one wins, one gets 409) and an `org.suspend` / `org.reactivate` audit row with
  `{ from, to, reason }`. Returns the org detail. It does not revoke `auth_sessions` (`app_admin` has no grant there,
  and must not get one): the status check on refresh and on every request is the lock. Suspending kicks open sockets.
  Billing is untouched: the Paddle subscription keeps running while suspended.

## Orders (critical path)
- `modules/ordering/state-machine.ts` exports `transitions` and `assertTransition(from, to, ctx)`.
- `OrderingService.placeOrder(ctx, dto)` in one transaction: idempotency lookup → counter increment →
  insert order + items (snapshots) → compute totals → `order_events` + `OutboxService.write`.
- Branch order types: `branches.supports_dine_in` / `supports_takeaway` (default true, CHECK at least one).
  `placeOrder` rejects an unsupported type with `ORDER_TYPE_NOT_SUPPORTED`; `TablesService` refuses table
  create and QR rotate when dine-in is off; `BranchesService.patch` refuses both off (`ORDER_TYPE_REQUIRED`)
  and turning a type off while it has open orders (`OPEN_ORDER_STATUSES`, includes pay-before-send drafts,
  `ORDER_TYPE_HAS_OPEN_ORDERS`) or, for dine-in, open table bills (`ORDER_TYPE_HAS_OPEN_BILLS`). `patch`
  and `placeOrder` both lock the branch row first (`FOR UPDATE` / `FOR SHARE`), so a toggle and an order race safely. Flags also ride on `/me`
  branches and the POS menu so the web can hide what the branch does not offer.
- Status change: `UPDATE ... WHERE id = $1 AND status = $from AND version = $v RETURNING *`;
  zero rows → `ConflictError` with the current order.

## Realtime
- Gateway verifies the token on handshake and joins only branches in the context.
- Only the outbox publisher emits order events (never controllers). `@socket.io/redis-emitter` publishes to
  room `branch:{branchId}` on namespace `/rt` using the default Redis key prefix `socket.io` (same as the
  Socket.io Redis adapter). Multiple worker processes use `FOR UPDATE SKIP LOCKED` so each row is published once.
- Failed publishes increment `attempts`, set `last_error`, and schedule `next_attempt_at` (`min(2^attempts s, 5 min)`).
  A batch stops after the first failure (no same-batch retry). After 10 failures, or when `branch_id` is missing,
  the row is marked dead (`dead_at` set, `published_at` stays NULL, error retained). Overlapping publisher ticks are prevented via chained `setTimeout`.
  On shutdown, the publisher job awaits the in-flight tick up to `OUTBOX_SHUTDOWN_TIMEOUT_MS` (default 10s) before the worker pool closes.
- Clients treat events as hints and refetch on reconnect.

## Web Push (order ready)
- Marking an order `ready` writes a second outbox row, `push.order_ready`, only when a browser is waiting.
  The realtime publisher skips that type; `PushSenderJob` drains it on its own timer with the same retry,
  backoff and dead-letter rules, so a slow push service never delays or repeats kitchen events.
- `PushSenderService` sends one push per subscription without `notified_at` (TTL 1 h, urgency high) and sets
  it after each success. 404/410 and other 4xx delete the subscription; 408, 429, 5xx and network errors
  keep it and fail the row, so only those are retried. A crash between send and mark can repeat one push,
  which replaces the first on screen (same tag).
- Nothing is sent when the order is no longer `ready` by the time the row is handled. Going back to the
  kitchen and ready again sends again; `completed` → `ready` (undo or reopen) does not.

## Observability
- nestjs-pino JSON logs with `reqId`, `orgId`, `userId`, `deviceId`; redact auth headers, passwords, PINs.
- Sentry (`@sentry/nestjs`) with tags orgId, branchId, route. `@nestjs/terminus`: `/v1/health`, `/v1/ready`.
- Swagger/OpenAPI generated from the Zod DTOs at `/v1/docs` (non-production).

## Testing
- E2E tests boot `AppModule` with `Test.createTestingModule` + Supertest against postgres-test; no DB mocks.
- Each endpoint: happy path, 400 validation, 403 permission, 404 other tenant.
- Unit tests for pure logic: state machine, totals/tax, business date.
