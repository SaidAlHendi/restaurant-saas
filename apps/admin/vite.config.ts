import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { sentryVitePlugin } from '@sentry/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const adminRoot = path.dirname(fileURLToPath(import.meta.url));

function gitSha(): string | undefined {
  try {
    return execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return undefined;
  }
}

/** Release name: explicit override, the commit the Cloudflare build runs on, else the local git sha. */
const release =
  process.env['SENTRY_RELEASE'] ??
  process.env['WORKERS_CI_COMMIT_SHA'] ??
  process.env['CF_PAGES_COMMIT_SHA'] ??
  gitSha();
/** Source maps are uploaded (then deleted from the output) only on builds that have a token. */
const uploadSourceMaps = Boolean(process.env['SENTRY_AUTH_TOKEN']);

export default defineConfig({
  define: { __SENTRY_RELEASE__: JSON.stringify(release ?? '') },
  build: { sourcemap: uploadSourceMaps ? 'hidden' : false },
  resolve: {
    // @app/shared dist is CJS (for Nest); Vite/Rollup needs ESM, so bundle from source.
    alias: {
      '@app/shared': path.join(adminRoot, '../../packages/shared/src/index.ts'),
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    // Last, so it sees the final bundle. Off without SENTRY_AUTH_TOKEN (local dev and CI).
    ...(uploadSourceMaps
      ? [
          sentryVitePlugin({
            authToken: process.env['SENTRY_AUTH_TOKEN'],
            org: process.env['SENTRY_ORG'],
            project: process.env['SENTRY_PROJECT'],
            release: release ? { name: release } : undefined,
            sourcemaps: { filesToDeleteAfterUpload: ['./dist/**/*.map'] },
            telemetry: false,
          }),
        ]
      : []),
  ],
  server: {
    port: 5175,
    host: true,
  },
});
