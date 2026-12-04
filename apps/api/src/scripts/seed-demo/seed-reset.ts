import fs from 'node:fs/promises';
import path from 'node:path';

import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';

import type { Env } from '../../config/env';
import { PROTECTED_ORG_IDS, SEED_ORG_SLUG_PREFIX, SEED_USER_EMAIL_SUFFIX } from './constants';

async function deleteLocalOrgStoragePrefix(env: Env, orgId: string): Promise<void> {
  if (env.STORAGE_DRIVER !== 'local') {
    process.stderr.write(
      `[seed-demo] STORAGE_DRIVER=${env.STORAGE_DRIVER}: images under orgs/${orgId}/ were not deleted\n`,
    );
    return;
  }
  const root = env.STORAGE_LOCAL_ROOT ?? path.join(process.cwd(), '.storage');
  const orgDir = path.join(root, 'orgs', orgId);
  await fs.rm(orgDir, { recursive: true, force: true });
}

type Tx = Parameters<Parameters<ReturnType<typeof drizzle>['transaction']>[0]>[0];

/**
 * Deletes the org's rows from every table that has an `org_id` column. Instead of a hand-kept table
 * order (it went stale whenever a table was added), it retries tables that are still referenced by
 * another one (FK 23503) after the others are gone, each try inside a savepoint.
 */
async function deleteOrgRows(tx: Tx, orgId: string): Promise<void> {
  const found = await tx.execute<{ table_name: string }>(sql`
    SELECT table_name FROM information_schema.columns
    WHERE table_schema = 'public' AND column_name = 'org_id' AND table_name <> 'organizations'
  `);
  let pending = found.rows.map((r) => r.table_name);
  while (pending.length > 0) {
    const blocked: string[] = [];
    for (const table of pending) {
      await tx.execute(sql`SAVEPOINT seed_reset_row`);
      try {
        await tx.execute(
          sql`DELETE FROM public.${sql.identifier(table)} WHERE org_id = ${orgId}::uuid`,
        );
        await tx.execute(sql`RELEASE SAVEPOINT seed_reset_row`);
      } catch (error) {
        const code = (error as { cause?: { code?: string } }).cause?.code;
        if (code !== '23503') throw error;
        await tx.execute(sql`ROLLBACK TO SAVEPOINT seed_reset_row`);
        blocked.push(table);
      }
    }
    if (blocked.length === pending.length) {
      throw new Error(
        `Cannot delete org rows, circular or external references: ${blocked.join(', ')}`,
      );
    }
    pending = blocked;
  }
}

export async function resetSeedOrgs(env: Env): Promise<string[]> {
  const pool = new pg.Pool({ connectionString: env.DATABASE_MIGRATION_URL });
  const db = drizzle(pool);
  const removedOrgIds: string[] = [];

  try {
    await db.transaction(async (tx) => {
      const orgRows = await tx.execute<{ id: string; slug: string }>(sql`
        SELECT id, slug FROM organizations
        WHERE slug LIKE ${`${SEED_ORG_SLUG_PREFIX}%`}
      `);

      for (const row of orgRows.rows) {
        if (PROTECTED_ORG_IDS.has(row.id)) {
          throw new Error(`Refusing to reset protected org id ${row.id}`);
        }
        removedOrgIds.push(row.id);
      }

      if (removedOrgIds.length === 0) {
        return;
      }

      for (const orgId of removedOrgIds) {
        await tx.execute(sql`SELECT set_config('app.org_id', ${orgId}, true)`);

        await deleteOrgRows(tx, orgId);
        await tx.execute(sql`DELETE FROM organizations WHERE id = ${orgId}::uuid`);
      }

      await tx.execute(sql`
        DELETE FROM users u
        WHERE u.email LIKE ${`%${SEED_USER_EMAIL_SUFFIX}`}
          AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = u.id)
      `);
    });
  } finally {
    await pool.end();
  }

  for (const orgId of removedOrgIds) {
    await deleteLocalOrgStoragePrefix(env, orgId);
  }

  return removedOrgIds;
}
