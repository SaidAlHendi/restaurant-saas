# Runbook: staging on the laptop

Staging runs the same containers as production will: Postgres 16, Redis 7, the API, the outbox worker and the public
site, started by `infra/staging/docker-compose.yml`. A Cloudflare Tunnel makes it reachable from the internet with no
router changes. The two static apps (`apps/web`, `apps/admin`) are not on the laptop; they go to Cloudflare Pages.

```
Browser -> Cloudflare -> tunnel -> cloudflared -> api (3000)   api-staging.getsahtain.com
                                              \-> site (3000)  menu-staging.getsahtain.com
Browser -> Cloudflare Pages                                    app-staging / admin-staging.getsahtain.com
```

Postgres and Redis publish no ports. Nothing on the laptop listens to the network except through the tunnel.

## 1. One-time setup on the laptop (inside Ubuntu)

Needs Docker Engine and git in Ubuntu (WSL2). Do not use Docker Desktop.

```
git clone https://github.com/saidalhendi/restaurant-saas.git ~/restaurant-saas
cd ~/restaurant-saas
git checkout dev
cp infra/staging/staging.env.example infra/staging/staging.env
./infra/staging/deploy.sh gen-secrets      # paste the printed lines into staging.env
nano infra/staging/staging.env             # fill in the rest (see below)
```

If the clone asks for a login, the repository is private: use `gh auth login` or a personal access token with read
access to this one repository.

`staging.env` is git-ignored and `deploy.sh` sets it to mode 600. Back it up in your password manager; losing it means
losing the database passwords.

### Values you must fill in

| Variable | Where it comes from |
|---|---|
| passwords and JWT secrets | `deploy.sh gen-secrets` |
| `CLOUDFLARE_TUNNEL_TOKEN` | section 2 |
| `S3_*` | Cloudflare R2 bucket for images, section 3 |
| `CORS_ORIGINS`, `WEB_APP_URL`, `PUBLIC_SITE_URL`, `PUBLIC_BROWSER_API_URL` | already set to the `*-staging.getsahtain.com` names |
| Paddle, Resend, social links | optional; billing stays off while `PADDLE_API_KEY` is empty |
| `VAPID_*` | order ready notifications, below; push stays off while the keys are empty |

### Order ready notifications (Web Push)

Generate the key pair once, on any machine with Node, and put both halves in `staging.env`:

```
npx web-push generate-vapid-keys
```

`VAPID_SUBJECT` is `mailto:support@getsahtain.com` (that mailbox must receive mail). Keep the keys: new ones
make existing subscriptions useless. Then `./infra/staging/deploy.sh update`. Phones need the site and API
on HTTPS, which the tunnel gives.

## 2. Cloudflare Tunnel (dashboard)

1. Cloudflare dashboard > **Zero Trust** > **Networks** > **Tunnels** > **Create a tunnel** > **Cloudflared**.
2. Name it `sahtain-staging`. On the install screen, copy only the **token** (the long string after `--token`) into
   `CLOUDFLARE_TUNNEL_TOKEN`. Do not run the install command it shows; the token is used by the container.
3. Add two public hostnames on that tunnel:

| Subdomain | Domain | Service type | URL |
|---|---|---|---|
| `api-staging` | `getsahtain.com` | HTTP | `api:3000` |
| `menu-staging` | `getsahtain.com` | HTTP | `site:3000` |

Cloudflare creates the DNS records for you. HTTPS is handled by Cloudflare.

## 3. Image storage (Cloudflare R2)

Staging runs with `NODE_ENV=production`, where the local-disk image driver is off, so images need an S3-compatible
bucket. Create an R2 bucket `sahtain-staging-media`, add a public custom domain (for example
`media-staging.getsahtain.com`), and an API token limited to that bucket. Fill `S3_ENDPOINT`, `S3_BUCKET`,
`S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_PUBLIC_BASE_URL`. Keep this bucket separate from the backup bucket.

## 4. Start it

```
./infra/staging/deploy.sh up
./infra/staging/deploy.sh status
```

The first run builds the images (about 10 minutes on a laptop), creates the database and the four roles
(`app_owner`, `app_user`, `app_worker`, `app_admin`), applies all migrations, then starts the API, worker, site and
tunnel. `status` should print `200 {"status":"ok",...}`.

Then open `https://api-staging.getsahtain.com/v1/ready` and `https://menu-staging.getsahtain.com` from your phone on
mobile data (not home Wi-Fi) to prove it works from outside.

### Create the first platform admin (once)

```
cd infra/staging
ADMIN_PASSWORD='choose-a-long-password' docker compose --env-file staging.env exec -T \
  -e ADMIN_PASSWORD api node dist/scripts/create-admin.js --email you@example.com --name "Your Name" --role super
```

(If your shell stores history, set the password with a space before the command or use `read -s ADMIN_PASSWORD`.)

## 5. Web and admin on Cloudflare (Workers static assets)

Cloudflare now steers new projects to Workers, which also serves static single-page apps. Each app has a
`wrangler.jsonc` that serves its `dist` folder and sends unknown paths (such as `/invite/:token`) to `index.html`.
Create one project per app from the same GitHub repository: **Compute > Workers & Pages > Create application >
Import a repository** (the Worker flow).

| | web | admin |
|---|---|---|
| Project name (must match `name` in the config) | `sahtain-web-staging` | `sahtain-admin-staging` |
| Build command | `pnpm install --frozen-lockfile && pnpm exec turbo run build --filter=@app/web` | `... --filter=@app/admin` |
| Deploy command | `npx wrangler deploy --config apps/web/wrangler.jsonc` | `npx wrangler deploy --config apps/admin/wrangler.jsonc` |
| Root directory | `/` | `/` |
| Build variable `VITE_API_URL` | `https://api-staging.getsahtain.com` | same |
| Build variable `VITE_PUBLIC_SITE_URL` | `https://menu-staging.getsahtain.com` | not needed |
| Custom domain (project > Settings > Domains & Routes) | `app-staging.getsahtain.com` | `admin-staging.getsahtain.com` |

After creating each project, open **Settings > Build > Branch control** and set the production branch to `dev`
(otherwise it builds `main`). `VITE_*` values are baked in at build time, so change them under **Settings > Build >
Variables and secrets** and trigger a new build.

## 6. Survive restarts and power cuts

Containers use `restart: unless-stopped`, so they come back when Docker starts. Docker must start with Ubuntu, and
Ubuntu must start with Windows:

1. In Ubuntu, once: `sudo systemctl enable docker` (the installer usually does this already).
2. In an **administrator PowerShell** on Windows, once:
   `powershell -ExecutionPolicy Bypass -File \\wsl$\Ubuntu-24.04\home\<you>\restaurant-saas\infra\staging\windows\install-autostart.ps1`
   This registers a task that starts Ubuntu at sign-in and keeps it running, and turns off sleep on AC power.
3. Turn on automatic sign-in so it comes back with nobody at the keyboard: press Win+R, run `netplwiz`, untick
   "Users must enter a user name and password", enter your password. (Anyone with physical access can then use the
   laptop, so keep it somewhere safe.)
4. Windows Settings > Windows Update > Advanced options > Active hours: set a window that covers the hours you test.
5. BIOS: set "After power loss" to "Power on" if the Lenovo has the option.

Test it: restart Windows, wait five minutes, then open the `/v1/ready` address from your phone.

## 7. Everyday commands (in `~/restaurant-saas`)

```
./infra/staging/deploy.sh update     # pull the latest branch, rebuild, restart, run new migrations
./infra/staging/deploy.sh status
./infra/staging/deploy.sh logs api   # or worker, site, cloudflared
./infra/staging/deploy.sh down       # stop (data is kept)
```

Rolling back: `git checkout <older commit>` then `deploy.sh up`. Migrations are not reversed; keep them backward
compatible for one release.

## 8. Error tracking (Sentry)

Off by default: with no DSN nothing is sent, in every app. Create Sentry projects first (one for the API and worker,
one each for web and admin, or one shared project; every event carries an `app` tag or `job` tag, so both work).
Copy each project's DSN from **Settings > Client Keys (DSN)**.

| Where | Variable | Value |
|---|---|---|
| `infra/staging/staging.env` (API and worker) | `SENTRY_DSN` | the API project's DSN |
| | `SENTRY_ENVIRONMENT` | `staging` (default in the compose file) |
| | `SENTRY_RELEASE` | optional, for example the git sha |
| | `SENTRY_TRACES_SAMPLE_RATE` | `0` (no performance data; raise to `0.1` later if wanted) |
| Cloudflare build variables, web and admin | `VITE_SENTRY_DSN` | that app's DSN (public by design, safe in the browser bundle) |
| | `VITE_SENTRY_ENVIRONMENT` | `staging` |
| Cloudflare build **secret**, web and admin | `SENTRY_AUTH_TOKEN` | token with `project:releases` and `org:read` scopes; turns on source map upload |
| Cloudflare build variables, web and admin | `SENTRY_ORG`, `SENTRY_PROJECT` | org slug and that app's project slug (needed with the token) |

The API picks the variables up with `./deploy.sh up` (recreate `api` and `worker`). Web and admin read `VITE_*` at build
time, so trigger a new build after changing them. Releases use the git sha (`WORKERS_CI_COMMIT_SHA` on Cloudflare);
with `SENTRY_AUTH_TOKEN` set the build uploads source maps and deletes them from the output.

**What is sent:** unexpected errors only. The API reports the final catch-all 500 branch (never 4xx, validation, auth or
upload-size errors), failed outbox and push jobs, and unexpected socket handshake errors. Events carry the tags `orgId`,
`branchId` and `route` (API), `job` (worker), `app` (browsers). Request bodies, cookies, query strings and the
authorization header are removed, the user is only `{ id }`, and Session Replay is off.

**Verify it:**
1. API: log in to the admin app as a `super` admin, then `POST https://api-staging.getsahtain.com/v1/admin/debug/sentry-test`
   with the admin bearer token (Postman: "Admin Sentry test"). It answers 500, and "Sentry test error ..." appears in the
   API project within a minute, tagged `route`.
2. Browser: open `https://admin-staging.getsahtain.com/debug/sentry` (no menu link; `super` admins only) and press
   **Throw a frontend error**. The "Something went wrong" screen shows and the error appears in the admin project with
   `app: admin`. The page's second button runs step 1 for you.

**Turn it off:** empty `SENTRY_DSN` in `staging.env` and recreate `api` and `worker`; empty `VITE_SENTRY_DSN` (and remove
`SENTRY_AUTH_TOKEN`) in Cloudflare and rebuild. Nothing else changes.

## Known limits

- **Not production grade by design:** it is one laptop on home internet. If the laptop, power or internet fails,
  staging is down. Use the VPS for the pilot.
- **No backups yet.** Nightly encrypted dumps to R2 and the restore test are the next piece of work. Until then the
  database lives only on the laptop. Do not keep anything irreplaceable in staging.
- **No uptime checks yet** (same follow-up). Error tracking is ready but off until you set a Sentry DSN (section 8).
- **Rate limits see the tunnel, not the visitor.** The API has no `trust proxy`, so per-IP limits (login, public
  forms) share one bucket behind the tunnel. Fine for testing, to be fixed before real traffic.
- **Paddle webhooks** need `https://api-staging.getsahtain.com/v1/billing/webhooks/paddle` added in the Paddle sandbox, and the sandbox
  keys in `staging.env`.
