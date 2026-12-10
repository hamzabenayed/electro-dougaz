import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Pool, PoolClient } from 'pg';

export type MigrationMode = 'manual' | 'baseline' | 'plan' | 'auto';
export interface Migration {
  filename: string;
  sql: string;
  checksum: string;
  automatic: boolean;
}
export interface AppliedMigration {
  filename: string;
  checksum?: string | null;
}
export class MigrationError extends Error {}
export const checksum = (value: string) => createHash('sha256').update(value).digest('hex');
export const normalizeSql = (value: string) => value.replaceAll('\r\n', '\n');

export async function loadMigrations(directory: string): Promise<Migration[]> {
  const names = (await readdir(directory))
    .filter((name) => name.endsWith('.sql') && name !== '_ledger.sql')
    .sort();
  if (!names.length || names.some((name) => !/^\d{14}_[a-z0-9_]+\.sql$/.test(name)))
    throw new MigrationError('Invalid migration filenames');
  let policy: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(await readFile(join(directory, '_policy.json'), 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    policy = parsed as Record<string, unknown>;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
      throw new MigrationError('Invalid migration review policy');
  }
  if (Object.keys(policy).some((name) => !names.includes(name)))
    throw new MigrationError('Review policy contains an unknown migration');
  return Promise.all(
    names.map(async (filename) => {
      const sql = normalizeSql(await readFile(join(directory, filename), 'utf8'));
      const digest = checksum(sql);
      const review = policy[filename] as
        { sha256?: unknown; backwardCompatible?: unknown; review?: unknown } | undefined;
      if (
        review !== undefined &&
        (!review ||
          review.sha256 !== digest ||
          review.backwardCompatible !== true ||
          typeof review.review !== 'string' ||
          !review.review.trim())
      )
        throw new MigrationError(`Invalid review or changed SQL: ${filename}`);
      return { filename, sql, checksum: digest, automatic: review !== undefined };
    })
  );
}

export function migrationPlan(
  files: Migration[],
  applied: AppliedMigration[],
  allowLegacy = false
) {
  // History must be an exact prefix: refuse removed/renamed/edited files, database
  // downgrades, and old migrations inserted underneath already-applied changes.
  for (const [index, row] of applied.entries()) {
    const file = files[index];
    if (!file || row.filename !== file.filename)
      throw new MigrationError('Migration history is not a prefix of this release');
    if (!row.checksum && !allowLegacy)
      throw new MigrationError('Legacy history needs one-time baseline approval');
    if (row.checksum && row.checksum !== file.checksum)
      throw new MigrationError(`Applied migration changed: ${file.filename}`);
  }
  const pending = files.slice(applied.length);
  return {
    pending,
    fingerprint: checksum(
      JSON.stringify({
        files: files.map(({ filename, checksum: sha, automatic }) => [filename, sha, automatic]),
        applied: applied.map(({ filename, checksum: sha }) => [filename, sha ?? null])
      })
    )
  };
}

async function history(client: PoolClient): Promise<AppliedMigration[]> {
  const table = await client.query<{ present: boolean }>(
    "SELECT to_regclass('schema_migrations') IS NOT NULL AS present"
  );
  if (!table.rows[0]?.present)
    throw new MigrationError('Migration ledger missing; complete initial deployment first');
  return (await client.query<AppliedMigration>('SELECT * FROM schema_migrations ORDER BY filename'))
    .rows;
}

export async function runMigrations(
  pool: Pool,
  directory: string,
  mode: MigrationMode,
  expectedPlan?: string
) {
  const files = await loadMigrations(directory);
  const client = await pool.connect();
  let transaction = false;
  try {
    await client.query(mode === 'plan' ? 'BEGIN READ ONLY' : 'BEGIN');
    transaction = true;
    await client.query(
      "SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='120s'; SET LOCAL idle_in_transaction_session_timeout='30s'"
    );
    const locked = await client.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_xact_lock(630924, 2) AS locked'
    );
    if (!locked.rows[0]?.locked) throw new MigrationError('Another migration operation is running');
    if (mode === 'manual' || mode === 'baseline')
      await client.query(await readFile(join(directory, '_ledger.sql'), 'utf8'));
    const applied = await history(client);
    const plan = migrationPlan(files, applied, mode === 'baseline');
    if (mode === 'baseline') {
      // Operator attestation of legacy file contents; never apply pending SQL.
      for (const file of files.slice(0, applied.length))
        await client.query(
          'UPDATE schema_migrations SET checksum=$2 WHERE filename=$1 AND checksum IS NULL',
          [file.filename, file.checksum]
        );
    } else {
      if ((mode === 'plan' || mode === 'auto') && plan.pending.some((file) => !file.automatic))
        throw new MigrationError(
          'Pending migration requires manual review; automatic deployment refused'
        );
      if (
        mode === 'auto' &&
        (!/^[a-f0-9]{64}$/.test(expectedPlan ?? '') || expectedPlan !== plan.fingerprint)
      )
        throw new MigrationError('Migration plan changed since preflight; deployment refused');
      if (mode !== 'plan') {
        // One transaction for the entire batch and ledger. Reviewed SQL must not
        // contain transaction control or non-transactional DDL.
        for (const file of plan.pending) {
          await client.query(file.sql);
          await client.query('INSERT INTO schema_migrations(filename,checksum) VALUES($1,$2)', [
            file.filename,
            file.checksum
          ]);
        }
      }
    }
    await client.query('COMMIT');
    transaction = false;
    return { pending: plan.pending.length, fingerprint: plan.fingerprint };
  } catch (error) {
    if (transaction) await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof MigrationError) throw error;
    throw new MigrationError(
      'Migration operation failed; inspect privately. Do not retry an uncertain deployment blindly.'
    );
  } finally {
    client.release();
  }
}
