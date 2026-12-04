# Roadmap (MVP)

## Status
Rewrite this section at the end of every session (max 30 lines).
- **Last task (2026-12-04):** Sentry (branch `feat/sentry-error-tracking`, PR to `dev`). Off without a DSN. API+worker: `src/instrument.ts` (first import of `main.ts`, `worker.ts`), `core/observability/sentry.ts`, capture only in the 5xx branch of `HttpExceptionFilter`, tags in `AuthGuard`, job tags in outbox/push jobs and the socket handshake, `POST /v1/admin/debug/sentry-test` (super). Web/admin: `lib/sentry.ts`, `Sentry.ErrorBoundary` + `AppCrashFallback`, hidden admin page `/debug/sentry`, `@sentry/vite-plugin` only with `SENTRY_AUTH_TOKEN`. Runbook section 8. Not tested against a real Sentry project. SDK v11 has no `sendDefaultPii`; `dataCollection` is used. Said still has to create the projects and set variables (see PR).
- **Before that (2026-12-02):** Admin 12e (branch `feat/admin-suspend-reactivate`): `PATCH /v1/admin/orgs/:id/status` with required reason (replaced the old POST suspend/reactivate), refresh now refuses blocked orgs, web `AccountBlockedNotice`. Not clicked through in a browser. Next: 12f Overview.
- **Previous (2026-12-01):** Web Push "order ready", part 2 of 2 (branch `feat/order-status-push`, PR to `dev`). Part 1 (PR #99) is merged.
- **How push works:** `push_subscriptions` (migration `0032`); `public-push.*` in `modules/public-menu`; `changeStatus` to `ready` writes a `push.order_ready` outbox row, drained by `PushSenderJob` (`core/push`), apart from realtime. Site: `features/order-status/push-*`, `/order-push-sw.js` (scope `/o/`), `/o/:token/manifest.webmanifest`. Details: `docs/backend-architecture.md` (Web Push).
- **Order status page (part 1):** `orders.public_token` (`0031`), `GET /v1/public/orders/:token`, site `/o/:token`, receipt QR.
- **Deploy:** run migrations 0031 + 0032; set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT=mailto:support@getsahtain.com` (runbook); `PUBLIC_BROWSER_API_URL`; `CORS_ORIGINS` lists the site; deploy API, worker, site together.
- **Not tested:** real phones (push on Android and iPhone, Home Screen install), real push services, printers. Docs-site pages are edited but Said must approve publishing.
- **Open problem (pre-existing):** `react-router build` of `apps/site` loops forever in Rollup tree-shaking (WSL; staging/CI not checked). It finishes with `build.rollupOptions.treeshake: false`.
- **Local tests:** `catalog-categories` e2e fails (413); `ordering-reopen` permission test exceeds 90 s (passes in ~2 min); `pnpm --filter @app/web test` passes 415 tests but exits 1 on a socket error after teardown in `App.test.tsx`.
- **Live updates (PR #96):** `@NotifyChange(scope)` on a write endpoint sends socket `data.changed` (tables, settings, branch, staff, devices, plan); web `useAppLiveSync` in `AppShellLayout` maps scope to RTK tags. Details in `docs/api-conventions.md` (Realtime). Polling left: POS offline fallback (60 s), Ready screen offline fallback (15 s; online it uses the display socket). e2e report: `node scripts/e2e-report/run.mjs` (needs redis, postgres, API; browser tests need web on :5173).
- **Admin restaurant page (2026-11-27):** `/restaurants/:id` now has a plan banner above every tab (`plan-summary.ts`), stat cards, a getting-started checklist and Overview / Branches / Team / Billing / History tabs. `GET /v1/admin/orgs/:id` returns more (additive; `admin-org-details.queries.ts`); migration `0030_admin_catalog_read` gives `app_admin` column-level SELECT on categories, products, tables, pos_devices (applied locally, needed on staging). Checked in a browser with mocked data only, not the real API. Lint and typecheck pass; 37 non-admin API e2e tests hit the 5s timeout locally (cause not checked).
- **State:** Steps 1-9 done. 10a done; 10b (Sentry, uptime, backup restore test) open, staging deploy in progress (`docs/runbook-staging.md`). Step 12 (admin) 12a-12e merged (12e: status endpoint with reason, refresh check, tenant suspended page); next 12f Overview. Menu look complete.
- **Gotchas:** use Node 22 (`.nvmrc`). After shared changes run `pnpm --filter @app/shared build`. e2e: `TS_NODE_PROJECT=./test/tsconfig.e2e.json pnpm exec jest --config test/jest-e2e.config.ts <name>` from `apps/api`. Root `.env` has CRLF. Migration `0024` does not exist.

- [x] 1. Monorepo scaffold, docker compose (Postgres, Redis), CI (lint, typecheck, test), deploy to staging
- [x] 1b. UI kit in packages/ui: shadcn/ui + Tailwind v4, themes cupcake/forest, first batch of components, /dev/ui showcase, ESLint UI-only rule (docs/ui-kit.md)
- [x] 2. Auth, organizations, branches, memberships, roles, RLS, tenant-isolation test suite
- [x] 3. Catalog: categories, products, modifiers, images (resize to WebP), ar/en translations
- [x] 4. Public menu page (cached at CDN) + QR codes
- [x] 5. Order model: tables, state machine, counters, idempotency, events, outbox
- [x] 6. Cashier PWA: create order, modifiers, dine-in/takeaway, table, notes, tax, payment, print
- [x] 7. Kitchen display: realtime, sound, age timer, status changes, resync on reconnect
- [x] 7b. Demo seed data
- [x] 7c. Cashier flow: pay before send, branch payment settings, POS orders page
- [x] 8. Owner dashboard: current/past orders, search, filters, details, today's report
- [x] 9. Staff and Settings: one dashboard Settings area with tabs Restaurant (name, logo, languages, tax), Branch (details, receipt header/footer, business day start, payment settings from 7c) and Staff & roles (owner/manager/cashier/kitchen, invite, PIN login, manager approval for cancel)
- [ ] 10. Billing: plans as data, 14-day trial, Paddle webhooks, entitlements; Sentry, uptime, backup restore test
- [ ] 11. Pilot in one real restaurant for a full weekend
- [ ] 12. Platform admin dashboard (internal, for us not tenants):
  - New `apps/admin` Vite app in the monorepo, same pattern as `apps/web`
  - New NestJS module `/v1/admin/*` guarded by a `platform_admin` role; uses the `app_owner` DB role to bypass tenant RLS, with every admin action audit-logged
  - Tenant list: organization, plan, status, branch count
  - [x] Suspend and reactivate a tenant (12e)
  - Impersonate a tenant for support (time-limited, audit-logged)
  - Billing overview: MRR and churn
  - Paddle subscription override
  - Feature flags per tenant

# Phase 2
- [ ] Shifts and cash close, discounts, refunds
- [ ] Offline queue for cashier
- [ ] Daily summary email/WhatsApp to owner
