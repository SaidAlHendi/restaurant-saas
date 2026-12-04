# Changelog

All notable user-facing changes to Sahtain. Format follows [Keep a Changelog](https://keepachangelog.com/): entries are grouped under Added, Changed, Fixed and Security. Older entries below are more technical.

## Unreleased

### Added
- Customers can turn on a phone notification on the order status page and are told when their order is ready, even with the browser closed. On iPhone, the page first has to be added to the Home Screen, and it shows how, also in Chrome and Firefox. The customer can turn the notification off again. Included in all paid plans.
- Customers can scan the QR code on their receipt to follow their order live (Received, Preparing, Ready, Picked up) with the pickup number, in Arabic or English, with sound and vibration when it is ready. The link stops working a day after the order is finished. Included in all paid plans.

### Changed
- A suspended or cancelled restaurant now sees a clear "account suspended, contact support" page (Arabic and English) instead of errors, and cannot get a new session until it is reactivated. Platform admins must now give a reason when suspending or reactivating a restaurant.
- The cashier's Take payment window is bigger and has an on-screen number pad for the cash amount, so the keyboard no longer pops up. It has two buttons: Record payment, and Pay + print, which also prints the receipt. A receipt is no longer printed automatically after paying.
- The order items list shows the base price of an item above its extras.
- Platform admin dashboard: the Restaurants, Paying subscriptions (formerly Active subscriptions), Trials and Churn cards and the suspended restaurants row now open the matching list and are marked as clickable. The subscriptions list can filter by paying subscriptions and canceled in the last 30 days.
- Dashboard: the Sales, Orders, Unpaid and Cancelled cards now open the matching orders of the selected day. Cards you can click have a tinted background, a brand-colour border and an arrow.
- Orders: new status filter “Counted in sales” (all orders except drafts, cancelled and refunded) and “Unpaid”, which also shows the amount still due.
- The landing page footer no longer repeats the "Start your free trial" button; it stays in the top bar.
- Orders (dashboard and POS), Menu → Products and the platform admin Users and Audit log lists now use page numbers (1, 2, 3 …) instead of "Load more", show 10 rows per page, and show the total count. Settings → Staff, Devices, Menu → Modifier groups and the admin Subscriptions list now have page numbers too.
- Plans now list every service on the landing page, in Billing and in the docs; services that are not available yet (multiple branches, advanced reports and export, custom roles, ordering from the table QR, API access, device limit) carry a "Soon" badge.
- The thank-you page on the landing site has a new look: your request shows as a kitchen ticket with the next three steps, beside a photo of the pass.
- The FAQ page has a new look (every question is a kitchen ticket on a dark rail, next to a photo) and now answers 15 questions about pricing, the trial, the menu, the kitchen, staff, receipts and data.

### Fixed
- The Ready screen now updates the moment an order is ready, without a timer, and stops working right away when its address is changed.
- Changes now show up instantly on screens that are already open, without reloading: staff, devices, tables, restaurant and branch settings, and plan changes. Screens no longer refresh on a timer.
- When a platform admin suspends a restaurant, its logged-in users are signed out right away, and a plan change takes effect at once instead of after up to 30 seconds.
- Dashboard: going back from the order list keeps the day you had selected.
- Dashboard: clicking a row under recent orders now opens that order.
- Platform admin and POS Orders, Bills and Tables: pages taller than the screen can be scrolled again, so the bottom rows and the page numbers are reachable.
- Settings → Menu look: the page no longer shows a second scrollbar.
- Settings → Menu look: the live preview now stays fully visible while you scroll through the options, and scrolls on its own if it is taller than the screen.
- Landing page: the tablet photo in the "smoother shift" section is no longer cropped so tightly, so the whole POS screen shows.

### Added
- Settings → Staff: filter the team by branch.
- Admin: the restaurant page now shows everything about a restaurant in tabs: orders and sales, branches and POS devices, team, plan limits and admin history.
- Admin: filter the Users list by role, restaurant and branch, and see each person's branches in the table.
- Menu look is part of the Menu plan and above: Free restaurants keep the default look. Owners can set a brand colour; Sahtain picks readable text and adjusts colours that are too close to the background. Downgrading keeps your saved look and brings it back when you upgrade.
- Settings → Menu look: owners choose the colour style, dish layout, banner headline (English and Arabic), a cover photo shown in an arch next to the banner, an optional category ticker, a closing line in the footer and the search box of the public QR menu, with a live preview. Saving updates the menu for guests within minutes.
- Restaurant and branch settings now warn before you leave the page with unsaved changes, so edits are no longer lost by accident.
- Branch setting for **Dine-in (tables)** and **Takeaway**: switch off what a branch doesn't offer. The POS then shows only the available order type, and new tables and QR codes are blocked when dine-in is off. At least one must stay on, and a type can't be turned off while it has open orders (dine-in: or open table bills).
- Reopen a completed order: managers and owners (and anyone the owner grants **Reopen completed orders**) can send a wrongly handed-over order back to Ready from the order sheet. Payment is unchanged; not possible once the table bill is closed.
- Handing over an order: tap **Picked up** (takeaway) or **Served** (dine-in) on a ready order, with a 10-second Undo. Ready orders now stay on the POS, kitchen and Ready screens until handed over, and an unpaid one opens payment first.
- Kitchen: tap **Ready** with a 5-second Undo, also straight from a New order. A lighter **Start** button on a New order moves it to Preparing. Undo keeps the items you had ticked.
- POS Orders: a **Today only** switch (off on Active, Awaiting payment and Ready, so open orders from earlier days stay visible) with a note when older open orders are hidden.
- Display currency: show prices to staff and guests in a second currency, using an exchange rate you set yourself. Each order keeps the rate it was created with.
- Add items to an order that was already sent to the kitchen, from the POS "add" mode. Only the new items are printed and sent.
- Modifier groups: create a group and its options in one step, right from the product form.
- Edit the modifiers of a line already in the cart.

### Changed
- The public QR menu has a new look: larger restaurant name, tappable dish rows with photo and price, and a cleaner category bar and language switch. It now supports four colour presets, three dish layouts (photo grid, list, text only), an optional hero headline and menu search.
- Landing page: new first screen with a bigger headline, the trial button beside it, and a staggered photo layout with the cashier screen, dining room and kitchen.
- QR codes page redesigned: the menu QR is a large featured panel, each table gets its own sign-style card, and every code has Download and Copy link buttons.
- POS bill sheet and payment dialog redesigned: the action buttons no longer overlap, the amount due is shown large, and payment method is a simple toggle.
- Rotating a table QR code now shows a spinner on the button and a success or error message.
- The Tables pages (dashboard and POS) now show each table as a restaurant table with chairs around it, instead of a plain list or cards. On the POS the table is coloured by free, busy or settled.
- Cancel and void errors on the POS (such as a wrong manager PIN or an order that already has payments) now appear as a pop-up message instead of inline text in the dialog.
- Sidebar and main screen are now separate rounded panels instead of square-edged blocks.
- Rounder corners across the app: buttons, cards, inputs and panels now have softer, larger radii.
- Dark mode is now a deep black and gray with the same paprika accent as light mode, instead of the blue and pink palette.
- Printed receipt redesigned: bold restaurant name, black order-number bar, itemised lines with quantities, a ruled grand total and a clear payment block.
- Dashboard Orders: every filter now has a label above it (Status, Order type, Payment method, Date), so "All" is no longer ambiguous.
- Numbers always use English digits (0-9), also in Arabic: prices, totals, dates, times, counts, and any number you type (Arabic-Indic digits are converted as you type).
- Order details redesigned: one clear, colour-coded layout on the POS and the dashboard, with a progress bar, items grouped by guest seat, totals with the display-currency rate, payments, a timeline (including reopen and undo) and one big action button per status. Works in English and Arabic. The dashboard order page now has the same action buttons as the POS (except Add items), shown only for what you are allowed to do.
- The kitchen display no longer has a Start button: ticking the first item starts the order.
- "Pay before send" now also applies to items added to an order that was already sent.
- The POS menu and kitchen display refresh on their own when the menu changes.

## 2026-11-12 - Base currency changeable before the first order

### Added
- `PATCH /v1/org/settings` accepts `defaultCurrency` while the restaurant has no orders. Price numbers stay as typed, every branch's `currency` follows, and a saved display currency is switched off unless the same save sets a new one with a rate. Once any order exists the change is refused with `409 BASE_CURRENCY_LOCKED`.
- `baseCurrencyLocked` on the org settings response; Settings shows a base currency picker until it is true.

### Changed
- A newly picked display currency starts with rounding that suits it (`defaultDisplaySteps` in `@app/shared`): 100 / 500 for large-number currencies such as SYP, LBP and IQD, no rounding for the others. An owner's own choice still wins.

## 2026-11-11 - Display currency

### Added
- A restaurant can keep prices in its base currency (`organizations.default_currency`) and show another currency to staff and guests: `display_currency`, `exchange_rate`, `exchange_rate_updated_at`, `display_item_step`, `display_total_step` on `organizations` (migration 0020). The owner types the rate by hand in Settings, Restaurant, Currency.
- Each order freezes the display currency, rate and rounding it was created with (`orders.display_currency`, `exchange_rate`, `display_item_step`, `display_total_step`), so a later rate change never changes past orders. Cash payments store the exact display-currency cash and change (`payments.display_tendered_minor`, `display_change_minor`).
- `display` (currency, rate, itemStep, totalStep, or null) on order responses, the POS menu and the public menu org; `displayRateUpdatedAt` on the POS menu; `displayTenderedMinor` on the payment body.
- One convert-and-round helper in `@app/shared` (`money/display-currency.ts`): prices round to the item step, totals to the total step, half up, integer math only.

### Changed
- Stored amounts and API amounts stay in the base currency. The POS, receipts, order pages and the public menu (including its JSON-LD prices) convert for display.
- `GET /v1/branches/:branchId/reports/daily` returns amounts already converted (each order at its frozen rate) with `currency` set to the display currency and `display` set, when a display currency is on.
- SYP is shown as `SYP` / `ل.س` instead of a bare `£`. Dashboard stat cards shrink long amounts to fit.

## 2026-11-09 - Per-branch availability for products and categories

### Added
- Products and categories stay shared across the organization, but each can be shown in all branches (default) or only in chosen branches: `available_in_all_branches` columns plus `product_branches` and `category_branches` (migration 0016). Existing items stay in all branches.
- `availableInAllBranches` and `branchIds` on product and category create, patch and responses; `GET /v1/products?branchId=` filters the list.
- Branch availability field in the product and category forms, a branch filter and an availability column on the products page.
- `GET /v1/me` now returns `allBranches` (the member can work in every branch).

### Changed
- POS menu, public branch menu and order creation only include products whose category and product are available in the branch (order lines for hidden products fail with `ORDER_PRODUCT_UNAVAILABLE`).
- Staff limited to some branches can only pick their own branches. They can hide an all-branches item from their branches, which turns it into an explicit list of the other branches. Only staff with access to every branch can choose "All branches".

## 2026-11-04 - Step 12a: admin API foundations

### Added
- `app_admin` Postgres role, `admin_users`, `admin_sessions`, `audit_logs` (migration 0013), `DATABASE_ADMIN_URL`, `JWT_ADMIN_SECRET`.
- `POST /v1/admin/auth/login|refresh|logout`, `GET /v1/admin/me`, `AdminAuthGuard`, `@RequireAdminRole`, `WithAdminService`.
- `pnpm --filter @app/api admin:create` to create the first platform admin.

### Changed
- Tenant auth now rejects suspended or cancelled organizations (`ORG_SUSPENDED`, `ORG_CANCELLED`).
- Local and CI setups must re-run `infra/postgres/init/01-roles.sql` (adds `app_admin`) before `db:migrate`.

## 2026-11-04 — Sahtain colors

### Changed
- Replaced the warm paprika palette with the Sahtain design colors (from the `sahtain-design` repo) in `packages/ui/src/styles/themes.css`.
  - Light: off-white canvas (`#f8f9f5`), white cards, deep forest-green primary (`#173f32`), pale-green secondary and active states (`#e8efe9`), amber accent and warning, muted text `#737a74`. The olive `accent-2` is now Sahtain green (`#285b46`).
  - Dark (`forest`): deep green surfaces, pale-green primary actions, amber timers.
  - New `--canvas` token for the page background, separate from card and sidebar surfaces.
  - New `data-surface="kds"` scope: the kitchen display renders on the dark green surface in either theme.
- Layout and shapes from the earlier rounded restyle (floating sidebar and headers, rounded cards, KDS tabs) are unchanged.

Work done while Said was away (2026-10-24). One section per branch/PR, newest first.

## `claude/project-thread-tx2tyq` — polish, warm restyle, canonical URLs

### Styling and color overhaul
- Replaced both palettes in `packages/ui/src/styles/themes.css` (theme names `cupcake`/`forest` kept so saved preferences still work).
  - Light: cream canvas, ivory cards, warm charcoal text, paprika (terracotta) brand, saffron highlight, paprika-tinted secondary.
  - Dark: warm espresso surfaces, the same hues lifted for contrast.
  - The brand is no longer green, so success/ready states stay visually distinct from primary actions.
- No component changes were needed for this: everything already uses the tokens.
- Before/after screenshots (desktop, mobile, English, Arabic, dark): `/mnt/project-files/reviews/restyle-2026-10-24/`.

### Kitchen display layout (fourth pass)
Said named the kitchen display as the one page still needing a layout refactor.
- Header: title with the branch as a subtitle (same height and padding as the other pages), sound and settings buttons on the end; the branch switcher moves to its own full-width row on phones.
- Phones: the three columns are now tabs (New, Preparing, Ready) with counts instead of one long stack; tablets and desktops still show all three side by side.
- Columns: empty columns show an icon and message in a dashed box instead of bare text.
- Fix: order cards were being squashed by their column so the Start/Ready button was cut off; cards no longer shrink.
- Rounded pass: cards use large radii, columns are more rounded, and the age marker is a rounded bar inside the card header instead of a hard edge.
- Screenshots: `kds-*.png` and `kds-round-*.png` in the same folder (the demo orders look old because the seed data is a day old, so every timer is red).

### Rounded sidebar and headers (fifth pass)
Said liked the rounder kitchen display and asked for the header and sidebar to match.
- The desktop sidebar and the page headers (dashboard, kitchen, cashier, phone top bar) are now floating rounded panels with a border and soft shadow, set in from the screen edge instead of full-bleed bars.
- The cashier cart panel is rounded to match.
- Screenshots: `rounded-*.png` in the same folder.

### Arabic font (sixth pass)
Said asked for a different Arabic font. The Arabic UI used the device's default font, which varies by phone and computer. It now uses Cairo (bundled with `@fontsource-variable/cairo`, no request to Google Fonts), set on `html[dir='rtl']` in `globals.css`. English keeps the system font. Screenshots: `font-before-ar-*.png` and `font-after-ar-*.png`. To try another font, change the one `font-family` rule and the import in `main.tsx`.

### Reverted: indigo/saffron identity
A third pass (indigo and saffron palette, star lattice, new fonts) was tried and reverted at Said's request (commits d5c545d and 8d43961). Said also clarified that "restyle" meant layout and structure of the sidebar, kitchen display and dashboard, not colors. The cream/paprika palette stays for now.

### Sidebar, kitchen display and dashboard restyle (second pass)
- **Sidebar:** header and footer separated by rules, tighter nav items with the active item tinted and its icon in the brand color, sub-menus (Menu, Cashier) indented under a rule instead of loose dots, and the footer is now a user card plus a compact icon row (theme, language, sign out, collapse) instead of three full-width rows.
- **Kitchen display:** columns sit on a soft tinted panel so white order cards stand out; cards get a colored edge bar by age (red/amber) instead of a thick border on every card; round check circles, pill timers, order notes on the highlight color.
- **Dashboard:** sales is the headline card in the brand color, every KPI has an icon, bars share one `BreakdownCard`, the double padding gap in cards is gone, table headers are aligned with their columns, and the date controls are one compact row.
- Screenshots: `after2-*.png` in the same folder.

### CI fix
- The first push failed the site build: prerendering `/`, `/ar` and `/en` now reads `PUBLIC_SITE_URL`, which is not set at build time. Those pages are server-rendered per request now (`prerender` removed in `react-router.config.ts`), so builds need no runtime env.

### Polish issues
You did not list the four issues in writing, so these are my best reading of them from running the app:
1. **Mobile branch chooser**: on POS, KDS and dashboard the branch select is now full width on phones (it was a cramped 50% or fixed-width box that wrapped next to Lock).
2. **Header alignment**: dashboard, POS and KDS headers now share the same minimum height and horizontal padding (`px-4 md:px-6`).
3. **Arabic top bar**: org and branch names are stored as "Arabic / English". They are now shown in the UI language only (new `localizedName` helper), and titles use `dir="auto"` so mixed text no longer scrambles or truncates on the wrong side.
4. **Duplicate Cancel**: dialogs and sheets had an X close button labeled "Cancel" plus a footer Cancel. The X is removed where a footer Cancel exists (Escape and backdrop click still close).

### Canonical URL
- `https://example.com` placeholders in the home routes replaced with `PUBLIC_SITE_URL` through route loaders (`homeCanonicalUrl`). If no loader data is available the canonical tag is omitted instead of guessed.

### Code review of main
- Spot-checked the order payment path (row lock, idempotency key, overpay and version checks): no bug found. `pnpm lint` and `pnpm typecheck` are clean across the repo, web tests pass (239). This was a targeted pass on top of the 2026-10-16 review, not a full audit.

## Second accent color (experiment)
- Added an olive `accent-2` token (`--brand-accent-2` in `themes.css`, exposed as `bg-accent-2` / `text-accent-2`).
- Toned down: olive only on stat-card icon chips, secondary badges (soft tint) and KDS column panels (15% tint). Active sidebar item and avatar use the primary-tinted secondary again.
- To remove: delete the token lines in `themes.css` and swap those three usages back (`bg-secondary text-secondary-foreground`, `text-muted-foreground/80`, `bg-foreground/5`).

---

When promoting `dev` to `staging`, rename `## Unreleased` to the promotion date (for example `## 2026-11-18`) and add a fresh empty `## Unreleased` above it.
