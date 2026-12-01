# Roadmap (MVP)

## Status
Rewrite this section at the end of every session (max 30 lines).
- **Staff branch filter (2026-12-01):** Settings → Staff filters by branch, client-side (`use-staff-settings-page.ts`, `StaffSettingsPageView.tsx`, en/ar); all-branch members match every branch; hidden with one branch. Not checked in a browser.
- **Live updates (PR #96):** `@NotifyChange(scope)` on a write endpoint sends socket `data.changed` (tables, settings, branch, staff, devices, plan); web `useAppLiveSync` in `AppShellLayout` maps scope to RTK tags. Details in `docs/api-conventions.md` (Realtime). Polling left: POS offline fallback (60 s), Ready screen offline fallback (15 s; online it uses the display socket). e2e report: `node scripts/e2e-report/run.mjs` (needs redis, postgres, API; browser tests need web on :5173).
- **Dashboard today clicks (2026-11-28):** Sales and Orders (`countedOnly=true`), Unpaid (`unpaidOnly=true`, Due column) and Cancelled cards link to the order list of the chosen day (`?date=`); recent-order rows open the order; clickable cards use `StatCard interactive`. Checked in a browser. Open: order detail shows browser time, lists show branch time; admin overview links Restaurants, Suspended and, for billing/super only, Paying subscriptions (`live=true`), Trials and Churn (`churned=true`). Deploy API and web together.
- **Admin restaurant page (2026-11-27):** `/restaurants/:id` now has a plan banner above every tab (`plan-summary.ts`), stat cards, a getting-started checklist and Overview / Branches / Team / Billing / History tabs. `GET /v1/admin/orgs/:id` returns more (additive; `admin-org-details.queries.ts`); migration `0030_admin_catalog_read` gives `app_admin` column-level SELECT on categories, products, tables, pos_devices (applied locally, needed on staging). Checked in a browser with mocked data only, not the real API. Lint and typecheck pass; 37 non-admin API e2e tests hit the 5s timeout locally (cause not checked).
- **Admin Users filters (2026-11-27):** `/users` filters by role, restaurant and branch and has a Branch column (`membershipCondition`, `branchNames` in `admin-users.service.ts`); fixed `menuItem` disabled style that greyed out every `Combobox` option. Restart dev servers (watchers went stale). Branch column not checked in a browser. Full API suite had 21 failures on one run (cause not checked).
- **State:** Steps 1-9 done. 10a done; 10b (Sentry, uptime, backup restore test) open, staging deploy in progress (`docs/runbook-staging.md`). Step 12 (admin) 12a-12d merged. Menu look complete.
- **Last task:** every long table now pages at 10 rows (`DEFAULT_PAGE_SIZE`): orders, products, admin users/audit/restaurants/subscriptions (server), devices and modifier groups (server, web), staff (client-side: its page needs the whole team). Pickers and reorderable lists stay unpaged. Admin subscriptions lost its 500-row cap and takes `?page=&pageSize=`; its plan filter now comes from `/v1/admin/plans`.
- **How it works:** `pagedListQuerySchema` (always paged) beside the opt-in `pageQuerySchema` in `packages/shared/src/page-pagination.ts`. Repos have `listX` + `countListedX` sharing one condition builder. Web: `lib/pagination.ts` (`listPaginationLabels`, `pageCountOf`) + `NumberedPagination` from `@app/ui` on dashboard orders, POS orders and products. Admin: `lib/AdminPagination.tsx` on Users and Audit. Realtime events refetch the current page instead of jumping to page 1.
- **Changed files:** shared (`page-pagination.ts`, `catalog/product.ts`, `orders/order.ts`, `admin/directory.ts`, index; `catalog/pagination.ts` deleted), api (products/ordering/admin users+audit services and repos; `lib/cursor.ts`, `lib/order-list-cursor.ts` deleted; e2e specs), web (orders, pos, menu hooks and views, `lib/pagination.ts`, en/ar locales; `CursorPagination`/`BoxedPagination` removed from `@app/ui` and dev-ui), admin (users, audit, restaurants on `AdminPagination`; `CursorPager`, `use-cursor-pages` deleted), docs, CHANGELOG.
- **Next steps:** not clicked in a browser: check the pager on Orders, POS orders, Products, admin Users/Audit in ar (RTL) and en.
- **Gotchas:** after shared changes run `pnpm --filter @app/shared build`. e2e: `TS_NODE_PROJECT=./test/tsconfig.e2e.json pnpm exec jest --config test/jest-e2e.config.ts <name>` from `apps/api`. Root `.env` has CRLF. Migration `0024` does not exist.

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
