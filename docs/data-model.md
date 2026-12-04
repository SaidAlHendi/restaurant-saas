# Data model (PostgreSQL)

Conventions: `id uuid` (UUIDv7, generated in app), `created_at`/`updated_at timestamptz default now()`.
Every tenant table has `org_id uuid not null references organizations` and RLS policy
`org_id = current_setting('app.org_id')::uuid`. Money = `bigint` minor units, suffix `_minor`.
Translatable text = `jsonb` like `{"ar":"…","en":"…"}`. Tax in basis points (`1500` = 15%).

## Platform & identity
- **users**: id, email (unique, nullable for PIN-only staff), password_hash, name, locale, is_platform_admin, platform_role (`super`|`support`|`billing`|null), last_login_at, **last_org_id** (nullable FK → organizations — login/switch-org preference)
- **auth_sessions**: id, user_id, **org_id** (FK → organizations — active org for this refresh session), token_hash (SHA-256 of refresh cookie), family_id, expires_at, revoked_at, replaced_by, user_agent, ip, created_at — refresh rotation + reuse detection; login/signup/switch-org set org_id; refresh inherits org_id on rotate
- **organizations**: id, name, slug (unique), country, default_currency (base currency: all stored amounts; the owner may change it only while the org has no orders, and branches follow), **display_currency** (nullable; currency shown to staff and guests), **exchange_rate** numeric(18,6) (display units for 1 base unit), exchange_rate_updated_at, display_item_step / display_total_step (rounding in whole display units, 0 = none), default_locale, locales text[], logo_key, **menu_theme** jsonb (nullable; public QR menu look `{preset: classic|forest|espresso|midnight, layout: grid|list|compact, hero:{enabled, headline{ar,en}, subline{ar,en}}, showSearch, showTicker, closingLine{ar,en}, brandColor? (#rrggbb)}`, null = default; shown to guests only while the plan has `menu.branding`, otherwise the default look is served and this value is kept untouched; validated by `menuThemeSchema`, an unparsable value falls back to the default), **menu_cover_key** (nullable; hero cover photo of the public menu, key of the 960px WebP, a 480px sibling sits beside it; a separate column, not part of `menu_theme`, because PATCH replaces the whole theme and must not be able to point at arbitrary storage keys), status (`trial`|`active`|`past_due`|`suspended`|`cancelled` — **app writes only** `active`|`suspended`; billing/trial state lives on `subscriptions`), created_at
- **branches**: id, org_id, name, slug, timezone, currency, tax_rate_bp int, tax_inclusive bool, day_start_hour smallint default 4, pay_before_send bool default false, accepts_card bool default true, pager_enabled bool default false, supports_dine_in bool default true, supports_takeaway bool default true (CHECK: at least one true), address jsonb, receipt_header, receipt_footer, is_active
- **roles**: id, org_id (null = system role), key (`owner`|`manager`|`cashier`|`kitchen`|custom), name, is_system
- **role_permissions**: role_id, permission_key, **org_id** (nullable; mirrors `roles.org_id`, set by `BEFORE INSERT/UPDATE` trigger `sync_role_permissions_org_id`) — PK(role_id, permission_key)
- **memberships**: id, org_id, user_id, role_id, pin_hash, pin_failed_attempts, pin_locked_until, invite_token_hash, invite_expires_at, invited_by_membership_id, all_branches bool, status (`active`|`invited`|`disabled`) — UNIQUE(org_id, user_id); partial unique on invite_token_hash when not null
- **membership_permission_overrides**: membership_id, permission_key, effect (`grant`|`deny`), org_id — PK(membership_id, permission_key). Effective permissions = role permissions + grants − denies; owner-managed, never applies to owners
- **membership_branches**: membership_id, branch_id, org_id — PK(membership_id, branch_id)
- **devices**: id, org_id, branch_id, type (`pos`|`kds`), name, token_hash, paired_at, last_seen_at, revoked_at
- **device_pairing_codes**: code (6 digits), org_id, branch_id, type, expires_at, used_at
- **tables**: id, org_id, branch_id, label, qr_token (unique), is_active

## Catalog
- **categories**: id, org_id, name jsonb, sort_order int, is_active, available_in_all_branches (default true), deleted_at
- **category_branches**: category_id, branch_id, org_id (PK category_id+branch_id). Rows only matter when `available_in_all_branches` is false: the category is shown in exactly those branches.
- **products**: id, org_id, category_id, name jsonb, description jsonb, price_minor bigint, image_key, is_active, available_in_all_branches (default true), sort_order, deleted_at
- **product_branches**: product_id, branch_id, org_id (PK product_id+branch_id). Same rule as `category_branches`. A product is shown in a branch when it is active, its category is active, and both the product and the category are available in that branch (all-branches flag or a row for that branch).
- **modifier_groups**: id, org_id, name jsonb, min_select smallint, max_select smallint, deleted_at
- **modifiers**: id, org_id, group_id, name jsonb, price_delta_minor bigint default 0, is_active, sort_order, deleted_at
- **product_modifier_groups**: product_id, group_id, org_id, sort_order — PK(product_id, group_id)
- **branch_product_overrides**: org_id, branch_id, product_id, price_minor (nullable), is_available bool — PK(branch_id, product_id)
- **menu_publications**: id, org_id, published_at, published_by — used to purge CDN cache

## Orders
- **branch_counters**: branch_id, business_date date, last_order_number int, org_id — PK(branch_id, business_date)
- **shifts**: id, org_id, branch_id, opened_by, opened_at, opening_cash_minor, closed_by, closed_at, counted_cash_minor, expected_cash_minor
- **orders**: id, org_id, branch_id, client_order_id uuid, order_number int, business_date date, type (`dine_in`|`takeaway`), status (`draft`|`placed`|`preparing`|`ready`|`completed`|`cancelled`|`refunded`) — no DB default; API sets `placed` on create unless branch `pay_before_send` and total &gt; 0 (`draft`, `placed_at` null until fully paid); zero-total orders are always `placed` and paid; `completed` means handed over (cashier tap on a `ready` order, never automatic) and fully paid (`422 ORDER_NOT_PAID` otherwise); undo moves `ready`→`preparing` and `completed`→`ready` are allowed only for the same actor within 15 s and are logged as order events with `undo: true`; a manager/owner reopen (`completed`→`ready`, permission `orders.reopen`, no time limit, not after the bill closes) is logged with payload `{ reopen: true, reason? }` and clears `completed_at`; **`shift_id` and `device_id` deferred** until shift/device tables exist (later nullable columns), customer_name, notes, subtotal_minor, discount_minor, tax_minor, total_minor, currency, **display_currency, exchange_rate, display_item_step, display_total_step** (all null, or the display currency frozen at creation; never updated), created_by (membership), cancel_reason, version int default 1, placed_at, completed_at, cancelled_at, created_at, updated_at
  - UNIQUE(branch_id, client_order_id); UNIQUE(branch_id, business_date, order_number)
  - public_token text null (migration 0031): random secret of the customer status page (128 bits for new orders; open orders were backfilled); UNIQUE where not null; resolved without BYPASSRLS by `public_resolve_order`
  - INDEX(org_id, branch_id, created_at desc); INDEX(branch_id, status) WHERE status in active states; INDEX(org_id, business_date)
- **push_subscriptions** (migration 0032): id, org_id, order_id (FK `(order_id, org_id)`, cascade delete), endpoint, p256dh, auth, locale (`ar`|`en`), created_at, notified_at (null until sent) — UNIQUE(order_id, endpoint). Tenant RLS. Visitors write through `public_add_push_subscription` / `public_remove_push_subscription` (SECURITY DEFINER, by order token); `app_worker` may select, set `notified_at` and delete. A trigger clears `notified_at` when an order leaves `ready` for `placed` or `preparing`, so it is announced again. Rows of orders finished over 24 h ago are removed hourly by `push_purge_finished()`.
- **order_items**: id, org_id, order_id, product_id, product_name_snapshot jsonb, unit_price_minor, quantity int, line_total_minor, notes, status (`awaiting_payment`|`pending`|`preparing`|`ready`|`voided`; `awaiting_payment` = addition to a sent order on a pay-before-send branch, hidden from the kitchen until the order is paid in full), is_addition bool, voided_at, void_reason, voided_by, created_at — INDEX(order_id)
- **order_item_modifiers**: id, org_id, order_item_id, modifier_id, name_snapshot jsonb, price_delta_minor
- **payments**: id, org_id, order_id, method (`cash`|`card`|`other`), amount_minor, tendered_minor, change_minor, display_tendered_minor, display_change_minor (cash counted in the order's display currency; null without one), status (`captured`|`refunded`), created_by, created_at
- **order_events** (append-only): id, org_id, order_id, type, from_status, to_status, payload jsonb, actor_membership_id, approved_by_membership_id (nullable FK → memberships — set when cancel/void used manager PIN approval), created_at — `device_id` deferred; `app_user` has INSERT+SELECT only (no UPDATE/DELETE); INDEX(order_id, created_at)

## Billing (migration 0012)
- **plans**: id, key (`free`|`menu`|`restaurant`|`business`), name, price_minor, currency, interval (`month`), per_branch, is_public, sort_order — global, no RLS, `app_user` SELECT only
- **plan_features**: plan_id, feature_key, limit_value int null — PK(plan_id, feature_key); missing limit row = unlimited
- **subscriptions**: id, org_id (unique, RLS), plan_id, status (`trialing`|`active`|`past_due`|`canceled`), branch_quantity, provider (`paddle`|null), provider_customer_id, provider_subscription_id, trial_ends_at, current_period_end, canceled_at, scheduled_change jsonb, provider_event_at, updated_at
- **billing_events**: id, provider, provider_event_id (unique), type, occurred_at, payload jsonb, processed_at, error — webhook idempotency (global, no RLS)

## Marketing (migration 0017)
- **leads**: id (UUIDv7), created_at, status (`new`|`contacted`|`won`|`lost`), name, restaurant_name, phone, email, country (ISO alpha-2, `ZZ` = other), branches, locale (`ar`|`en`), message null, utm_source/medium/campaign/term/content null, gclid null, fbclid null, referrer null, landing_path null — written by the public contact form. Platform-level (no `org_id`, no RLS); `app_user` has INSERT only (no SELECT), so request handlers cannot read leads back. Not seeded (runtime data).

## Reporting
- **MVP dashboards (roadmap 8):** computed live from `orders`, `payments`, and `order_items` per branch and
  `business_date` (no writes to aggregate tables yet).
- **Aggregate tables (advanced reports / worker, later):**
- **daily_sales**: org_id, branch_id, business_date, orders_count, cancelled_count, gross_minor, discount_minor, tax_minor, net_minor, dine_in_count, takeaway_count, cash_minor, card_minor — PK(branch_id, business_date)
- **daily_product_sales**: org_id, branch_id, business_date, product_id, quantity, revenue_minor — PK(branch_id, business_date, product_id)
- **hourly_sales**: org_id, branch_id, business_date, hour smallint, orders_count, revenue_minor — PK(branch_id, business_date, hour)

## Infrastructure tables
- **outbox_events**: id, org_id, branch_id (nullable), type, aggregate_id, payload jsonb, created_at, published_at, dead_at timestamptz (nullable), attempts int default 0, last_error text, next_attempt_at timestamptz (nullable backoff) — partial INDEX(created_at, id) WHERE published_at IS NULL AND dead_at IS NULL; worker skips rows with next_attempt_at in the future and rows with dead_at set (poison / missing branch_id after max attempts)
- **audit_logs**: id, org_id, actor_user_id, action, entity, entity_id, before jsonb, after jsonb, ip, created_at
- **idempotency_keys** (generic, for non-order POSTs): key, org_id, endpoint, response jsonb, created_at

## Business date
`business_date = date((now() at time zone branch.timezone) - make_interval(hours => branch.day_start_hour))`
computed once when the order is created and never changed.

## Later (not MVP): partition `orders`, `order_items`, `order_events` monthly by `created_at`;
read replica for reports; archive orders older than plan retention.
