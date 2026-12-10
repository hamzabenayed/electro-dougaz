import { resolve } from 'node:path';
import { config } from 'dotenv';
import { Pool } from 'pg';
import { runMigrations, MigrationError, type MigrationMode } from './migration-runner.js';

config({ path: resolve(process.cwd(), '../../.env'), quiet: true });
const mode = process.env.MIGRATION_MODE ?? 'manual';
if (!['manual', 'baseline', 'plan', 'auto'].includes(mode))
  throw new Error('Invalid migration mode');
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 1,
  connectionTimeoutMillis: 10000
});
try {
  const result = await runMigrations(
    pool,
    resolve(process.cwd(), process.env.MIGRATIONS_DIR ?? '../../apps/shared/migrations'),
    mode as MigrationMode,
    process.env.MIGRATION_PLAN_SHA256
  );
  process.stdout.write(`${mode} ${result.pending} ${result.fingerprint}\n`);
} catch (error) {
  // Never print raw database/connection errors, SQL or row values.
  process.stderr.write(
    `${error instanceof MigrationError ? error.message : 'Migration operation failed'}\n`
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}
