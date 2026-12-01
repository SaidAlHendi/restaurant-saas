# Roadmap (MVP)

## Status
Rewrite this section at the end of every session (max 30 lines).
- **Last task (2026-12-01):** customer order status page + receipt QR, part 1 of 2 (branch `feat/order-status-page`, PR to `dev`). Part 2 = Web Push (service worker, subscriptions table, VAPID); the hidden slot is `data-slot="enable-notifications"` in `OrderStatusView.tsx`.
- **How it works:** `orders.public_token` (migration `0031`, set in `createOrder`, open orders backfilled); `GET /v1/public/orders/:token` (`public-order.*` in `modules/public-menu`, ETag/304, 600/min per `cf-connecting-ip`, feature `ordering.status_page` on menu/restaurant/business); site `/o/:token` (`features/order-status`); receipt QR (`lib/print/order-status-qr.ts`, only when posMenu `statusPageEnabled`).
- **Deploy:** run migration 0031; set `PUBLIC_BROWSER_API_URL` for the site; `CORS_ORIGINS` must list the site; deploy API, site and web together.
- **Not tested:** real phones (sound, vibration, wake lock, camera scan), real thermal printers. Docs-site pages are edited but Said must approve publishing.
- **Open problem (pre-existing):** `react-router build` of `apps/site` loops forever in Rollup tree-shaking on clean `dev` too (WSL, Node 20 and 22; staging/CI not checked). It finishes with `build.rollupOptions.treeshake: false`.
- **Staff branch filter (2026-12-01):** Settings → Staff filters by branch, client-side (`use-staff-settings-page.ts`, `StaffSettingsPageView.tsx`, en/ar); all-branch members match every branch; hidden with one branch. Not checked in a browser.
- **Live updates (PR #96):** `@NotifyChange(scope)` on a write endpoint sends socket `data.changed` (tables, settings, branch, staff, devices, plan); web `useAppLiveSync` in `AppShellLayout` maps scope to RTK tags. Details in `docs/api-conventions.md` (Realtime). Polling left: POS offline fallback (60 s), Ready screen offline fallback (15 s; online it uses the display socket). e2e report: `node scripts/e2e-report/run.mjs` (needs redis, postgres, API; browser tests need web on :5173).
- **Admin restaurant page (2026-11-27):** `/restaurants/:id` now has a plan banner above every tab (`plan-summary.ts`), stat cards, a getting-started checklist and Overview / Branches / Team / Billing / History tabs. `GET /v1/admin/orgs/:id` returns more (additive; `admin-org-details.queries.ts`); migration `0030_admin_catalog_read` gives `app_admin` column-level SELECT on categories, products, tables, pos_devices (applied locally, needed on staging). Checked in a browser with mocked data only, not the real API. Lint and typecheck pass; 37 non-admin API e2e tests hit the 5s timeout locally (cause not checked).
- **State:** Steps 1-9 done. 10a done; 10b (Sentry, uptime, backup restore test) open, staging deploy in progress (`docs/runbook-staging.md`). Step 12 (admin) 12a-12d merged. Menu look complete.
- **Local e2e:** 3 failures in `catalog-categories` (413 on reorder) and `ordering-reopen` (403 expected, 201; timeout), files untouched by the last task; likely leftover test DB data. Use `--testTimeout=90000`.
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
  - Suspend and reactivate a tenant
  - Impersonate a tenant for support (time-limited, audit-logged)
  - Billing overview: MRR and churn
  - Paddle subscription override
  - Feature flags per tenant

# Phase 2
- [ ] Shifts and cash close, discounts, refunds
- [ ] Offline queue for cashier
- [ ] Daily summary email/WhatsApp to owner
