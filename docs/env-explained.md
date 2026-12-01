# Environment variables

Copy `.env.example` to `.env` at the repo root. Never commit real secrets.

## Core

| Variable | Notes |
|----------|--------|
| `DATABASE_URL` | API runtime (`app_user`) |
| `DATABASE_MIGRATION_URL` | Migrations (`app_owner`) |
| `DATABASE_WORKER_URL` | Outbox worker (`app_worker`) when `APP_ROLE` is `worker` or `all` |
| `DATABASE_ADMIN_URL` | Platform admin API (`app_admin`, BYPASSRLS, narrow grants); required when `APP_ROLE` is `api` or `all` |
| `REDIS_URL` | Shared Redis |
| `JWT_ACCESS_SECRET` | Min 32 characters |
| `JWT_ADMIN_SECRET` | Min 32 characters, must differ from `JWT_ACCESS_SECRET`; signs admin tokens (`JWT_ADMIN_TTL`, default 10m) |
| `WEB_APP_URL` | Invite links |

## Order status page and receipt QR

| Variable | Used by | Meaning |
| --- | --- | --- |
| `VITE_PUBLIC_SITE_URL` | `apps/web` (build time) | Site origin printed in the receipt QR (`<origin>/o/<token>`). |
| `PUBLIC_API_URL` | `apps/site` (server) | API address for server rendering. |
| `PUBLIC_BROWSER_API_URL` | `apps/site` | Optional. API address the visitor's browser polls. Set it when `PUBLIC_API_URL` is internal. Falls back to `PUBLIC_API_URL`. |
| `CORS_ORIGINS` | API | Must include the site origin, or the page cannot poll. |

## Order ready notifications (Web Push)

Set on the API and the worker. Without keys, push is off: the key route answers 404 and the page shows no button. Setting one key without the other two variables stops the process at startup. The site needs no variable; it asks the API for the public key.

| Variable | Meaning |
| --- | --- |
| `VAPID_PUBLIC_KEY` | Public half of the key pair (`npx web-push generate-vapid-keys`). Browsers subscribe with it. |
| `VAPID_PRIVATE_KEY` | Private half. Secret; used by the worker to sign pushes. |
| `VAPID_SUBJECT` | Contact the push services see: `mailto:support@getsahtain.com`. Never a personal address. |

Changing the keys makes existing subscriptions useless.

## Paddle Billing (API)

All optional. Checkout is enabled only when `PADDLE_API_KEY` **and** all three price ids are set.

| Variable | Notes |
|----------|--------|
| `PADDLE_ENV` | `sandbox` (default) or `production` — selects API base URL |
| `PADDLE_API_KEY` | Server-side key (never expose to the browser) |
| `PADDLE_WEBHOOK_SECRET` | Required to accept webhooks. If unset, every webhook returns **401** and the API logs one warning at startup |
| `PADDLE_PRICE_MENU` | Paddle price id for Menu |
| `PADDLE_PRICE_RESTAURANT` | Paddle price id for Restaurant |
| `PADDLE_PRICE_BUSINESS` | Paddle price id for Business |

Webhook route: `POST /v1/billing/webhooks/paddle` (raw body + `Paddle-Signature`).

Web (2c, not required for API tests): `VITE_PADDLE_CLIENT_TOKEN`, `VITE_PADDLE_ENV`.

## Manual sandbox check

1. Run the API locally with sandbox Paddle env vars set (including webhook secret and the three price ids).
2. Expose the API with a tunnel, e.g. `cloudflared tunnel --url http://localhost:3000` or ngrok.
3. In the Paddle sandbox dashboard, set the webhook URL to  
   `https://<tunnel-host>/v1/billing/webhooks/paddle` and subscribe to subscription + transaction events.
4. From the owner Billing UI (2c) or Paddle overlay, subscribe using test card `4242 4242 4242 4242`.
5. Confirm the org’s `subscriptions` row: `provider = paddle`, status `active`, provider ids and `current_period_end` set; `GET /v1/me` entitlements show `reason: paid` and the mapped plan.
