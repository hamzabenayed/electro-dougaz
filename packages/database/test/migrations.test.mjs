import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import {
  checksum,
  normalizeSql,
  loadMigrations,
  migrationPlan,
  runMigrations
} from '../dist/migration-runner.js';

const first = '20260101010000_first.sql';
const second = '20260102010000_second.sql';
const third = '20260103010000_third.sql';
const ledger = await readFile(
  new URL('../../../apps/shared/migrations/_ledger.sql', import.meta.url),
  'utf8'
);
async function fixture(t, files = { [first]: 'CREATE TABLE example(id integer);' }, reviewed = []) {
  const dir = await mkdtemp(join(tmpdir(), 'electro-migration-test-'));
  t.after(() => rm(dir, { recursive: true, force: true })); // Only this new synthetic fixture.
  await writeFile(join(dir, '_ledger.sql'), ledger);
  for (const [name, sql] of Object.entries(files)) await writeFile(join(dir, name), sql);
  await writeFile(
    join(dir, '_policy.json'),
    JSON.stringify(
      Object.fromEntries(
        reviewed.map((name) => [
          name,
          {
            sha256: checksum(normalizeSql(files[name])),
            backwardCompatible: true,
            review: 'Synthetic reviewed test SQL'
          }
        ])
      )
    )
  );
  return dir;
}
test('review approval is tied to exact normalized SQL and defaults to manual', async (t) => {
  const dir = await fixture(t, { [first]: 'SELECT 1;\r\n', [second]: 'SELECT 2;' }, [first]);
  const files = await loadMigrations(dir);
  assert.equal(files[0].automatic, true);
  assert.equal(files[0].checksum, checksum('SELECT 1;\n'));
  assert.equal(files[1].automatic, false);
  await writeFile(join(dir, first), 'DROP TABLE example;');
  await assert.rejects(loadMigrations(dir), /changed SQL/);
});
test('missing, edited, reordered and legacy history are rejected', async (t) => {
  const dir = await fixture(t, { [first]: 'SELECT 1;', [second]: 'SELECT 2;' });
  const files = await loadMigrations(dir);
  for (const applied of [
    [{ filename: first }],
    [{ filename: first, checksum: '0'.repeat(64) }],
    [{ filename: second, checksum: files[1].checksum }],
    [{ filename: '20250101000000_unknown.sql', checksum: files[0].checksum }]
  ])
    assert.throws(() => migrationPlan(files, applied));
  assert.equal(migrationPlan(files, [{ filename: first }], true).pending.length, 1);
  assert.equal(
    migrationPlan(files, [{ filename: first, checksum: files[0].checksum }]).pending.length,
    1
  );
});
test('repository review policy matches immutable SQL', async () => {
  const files = await loadMigrations(
    fileURLToPath(new URL('../../../apps/shared/migrations', import.meta.url))
  );
  assert.ok(files.length >= 14);
  assert.equal(files.find((f) => f.filename.includes('product_deletion_history')).automatic, true);
});

const databaseUrl = process.env.TEST_MIGRATION_DATABASE_URL;
async function database(t) {
  const url = new URL(databaseUrl);
  assert.ok(
    ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname),
    'Disposable localhost database required'
  );
  const schema = `migration_test_${randomUUID().replaceAll('-', '')}`;
  const admin = new Pool({ connectionString: url.toString() });
  await admin.query(`CREATE SCHEMA "${schema}"`);
  url.searchParams.set('options', `-c search_path=${schema},public`);
  const pool = new Pool({ connectionString: url.toString() });
  t.after(async () => {
    await pool.end();
    assert.match(schema, /^migration_test_[a-f0-9]{32}$/);
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
  });
  return pool;
}
test(
  'PostgreSQL: fresh installation of the complete schema is repeatable',
  { skip: !databaseUrl },
  async (t) => {
    const pool = await database(t);
    const directory = fileURLToPath(new URL('../../../apps/shared/migrations', import.meta.url));
    const files = await loadMigrations(directory);
    assert.equal((await runMigrations(pool, directory, 'manual')).pending, files.length);
    assert.equal((await runMigrations(pool, directory, 'manual')).pending, 0);
    assert.equal((await runMigrations(pool, directory, 'plan')).pending, 0);
    assert.equal((await pool.query('SELECT * FROM products')).rowCount, 0);
    assert.equal(
      (await pool.query('SELECT * FROM schema_migrations WHERE checksum IS NOT NULL')).rowCount,
      files.length
    );
  }
);
test(
  'PostgreSQL: baseline is explicit; plan is read-only; repeat apply is safe',
  { skip: !databaseUrl },
  async (t) => {
    const pool = await database(t);
    const dir = await fixture(
      t,
      {
        [first]: 'CREATE TABLE example(id integer);',
        [second]: 'ALTER TABLE example ADD COLUMN note text;'
      },
      [second]
    );
    await pool.query(
      'CREATE TABLE schema_migrations(filename text PRIMARY KEY,applied_at timestamptz DEFAULT now()); CREATE TABLE example(id integer); INSERT INTO example VALUES(42)'
    );
    await pool.query('INSERT INTO schema_migrations(filename) VALUES($1)', [first]);
    await assert.rejects(runMigrations(pool, dir, 'plan'), /baseline/);
    await runMigrations(pool, dir, 'baseline');
    assert.equal((await pool.query('SELECT * FROM schema_migrations')).rowCount, 1);
    const plan = await runMigrations(pool, dir, 'plan');
    assert.equal(plan.pending, 1);
    await assert.rejects(pool.query('SELECT note FROM example'));
    await assert.rejects(runMigrations(pool, dir, 'auto', '0'.repeat(64)), /plan changed/);
    await runMigrations(pool, dir, 'auto', plan.fingerprint);
    assert.deepEqual((await pool.query('SELECT * FROM example')).rows, [{ id: 42, note: null }]);
    const repeat = await runMigrations(pool, dir, 'plan');
    assert.equal(repeat.pending, 0);
    await runMigrations(pool, dir, 'auto', repeat.fingerprint);
    assert.equal((await pool.query('SELECT * FROM schema_migrations')).rowCount, 2);
  }
);
test('PostgreSQL: unreviewed SQL cannot run automatically', { skip: !databaseUrl }, async (t) => {
  const pool = await database(t);
  const dir = await fixture(t);
  await runMigrations(pool, dir, 'baseline');
  await assert.rejects(runMigrations(pool, dir, 'plan'), /manual review/);
  await assert.rejects(runMigrations(pool, dir, 'auto', 'a'.repeat(64)), /manual review/);
  assert.equal((await pool.query('SELECT * FROM schema_migrations')).rowCount, 0);
  await runMigrations(pool, dir, 'manual');
  assert.equal((await runMigrations(pool, dir, 'plan')).pending, 0);
});
test(
  'PostgreSQL: batch failure rolls back ALL new SQL and ledger rows without logging data',
  { skip: !databaseUrl },
  async (t) => {
    const pool = await database(t);
    const dir = await fixture(
      t,
      {
        [first]: 'CREATE TABLE example(id integer);',
        [second]: 'ALTER TABLE example ADD COLUMN note text;',
        [third]: "DO $$ BEGIN RAISE EXCEPTION 'sensitive-synthetic-value'; END $$;"
      },
      [first, second, third]
    );
    await runMigrations(pool, dir, 'baseline');
    const plan = await runMigrations(pool, dir, 'plan');
    await assert.rejects(runMigrations(pool, dir, 'auto', plan.fingerprint), (error) => {
      assert.doesNotMatch(error.message, /sensitive-synthetic-value/);
      return /Migration operation failed/.test(error.message);
    });
    assert.equal((await pool.query('SELECT * FROM schema_migrations')).rowCount, 0);
    assert.equal((await pool.query("SELECT to_regclass('example') AS name")).rows[0].name, null);
  }
);
test(
  'PostgreSQL: migration lock and checksum drift block execution',
  { skip: !databaseUrl },
  async (t) => {
    const pool = await database(t);
    const dir = await fixture(t);
    await runMigrations(pool, dir, 'manual');
    const client = await pool.connect();
    try {
      await client.query('BEGIN; SELECT pg_advisory_xact_lock(630924,2)');
      await assert.rejects(runMigrations(pool, dir, 'plan'), /Another migration/);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
    await writeFile(join(dir, first), 'DROP TABLE example;');
    await assert.rejects(runMigrations(pool, dir, 'plan'), /Applied migration changed/);
    assert.equal((await pool.query('SELECT * FROM example')).rowCount, 0);
  }
);

test(
  'PostgreSQL: upgrades the real legacy shop schema without changing existing stock',
  { skip: !databaseUrl },
  async (t) => {
    const pool = await database(t);
    const directory = fileURLToPath(new URL('../../../apps/shared/migrations', import.meta.url));
    const files = await loadMigrations(directory);
    await pool.query(
      'CREATE TABLE schema_migrations(filename text PRIMARY KEY,applied_at timestamptz DEFAULT now())'
    );
    const previous = files.filter(
      (file) => file.filename < '20261210010000_product_deletion_history.sql'
    );
    for (const file of previous) {
      await pool.query(file.sql);
      await pool.query('INSERT INTO schema_migrations(filename) VALUES($1)', [file.filename]);
    }
    const variant = (
      await pool.query(`WITH product AS (
    INSERT INTO products(category_id,name,slug) SELECT id,'Synthetic legacy','legacy' FROM categories WHERE slug='smartphones' RETURNING id
    ) INSERT INTO product_variants(product_id,sku,name,price_millimes,stock_quantity) SELECT id,'LEGACY','Standard',1000,4 FROM product RETURNING id`)
    ).rows[0];
    await pool.query(
      "INSERT INTO stock_movements(variant_id,quantity_delta,reason) VALUES($1,4,'initial_stock')",
      [variant.id]
    );
    await runMigrations(pool, directory, 'baseline');
    const plan = await runMigrations(pool, directory, 'plan');
    assert.equal(plan.pending, files.length - previous.length);
    await runMigrations(pool, directory, 'auto', plan.fingerprint);
    assert.equal(
      (await pool.query('SELECT stock_quantity FROM product_variants WHERE id=$1', [variant.id]))
        .rows[0].stock_quantity,
      4
    );
    assert.deepEqual(
      (
        await pool.query(
          'SELECT stock_before,stock_after,deleted_variant_id FROM stock_movements WHERE variant_id=$1',
          [variant.id]
        )
      ).rows,
      [{ stock_before: 0, stock_after: 4, deleted_variant_id: null }]
    );
    assert.equal((await runMigrations(pool, directory, 'plan')).pending, 0);
  }
);
