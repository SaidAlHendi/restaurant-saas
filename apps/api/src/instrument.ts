// Must be the first import of main.ts and worker.ts: Sentry has to patch modules before they load.
import { loadDotenvFromMonorepoRoot } from './config/load-dotenv';
import { initSentry } from './core/observability/sentry';

loadDotenvFromMonorepoRoot();
initSentry(process.env);
