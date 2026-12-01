import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { Pool } from 'pg';
import { ConfigService } from '@nestjs/config';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { DatabaseService } from '../src/database/database.service.js';
import { CatalogService } from '../src/modules/catalog/catalog.service.js';
import { lockIntegrationDatabase } from './integration-lock.js';

const databaseUrl = process.env.TEST_PERFORMANCE_DATABASE_URL;
describe.skipIf(!databaseUrl)('Catalogue optimization PostgreSQL checks', () => {
  const schema = `performance_test_${randomUUID().replaceAll('-', '')}`;
  let admin: Pool;
  let unlock: (() => Promise<void>) | undefined;
  let pool: Pool;
  let db: DatabaseService;
  let categoryId: string;
  beforeAll(async () => {
    const url = new URL(databaseUrl!);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
      throw new Error('Localhost test database required');
    admin = new Pool({ connectionString: url.toString() });
    unlock = await lockIntegrationDatabase(admin);
    await admin.query(`CREATE SCHEMA "${schema}"`);
    url.searchParams.set('options', `-c search_path=${schema},public`);
    pool = new Pool({ connectionString: url.toString() });
    db = new DatabaseService(new ConfigService({ DATABASE_URL: url.toString() }));
    const directory = resolve(__dirname, '../../shared/migrations');
    for (const name of readdirSync(directory)
      .filter((name) => name.endsWith('.sql'))
      .sort())
      await pool.query(readFileSync(resolve(directory, name), 'utf8'));
    categoryId = (
      await pool.query<{ id: string }>(
        "INSERT INTO categories(name,slug) VALUES('Synthetic','synthetic') RETURNING id"
      )
    ).rows[0]!.id;
    await pool.query(
      `INSERT INTO products(category_id,name,slug,status,description)
      SELECT $1,CASE WHEN n=42 THEN 'NeedleXZ phone' ELSE 'Product '||md5(n::text) END,
      'fixture-'||n,'published',repeat('Synthetic description ',50) FROM generate_series(1,3000) n`,
      [categoryId]
    );
    await pool.query(`INSERT INTO product_variants(product_id,sku,name,price_millimes,compare_at_price_millimes,stock_quantity)
      SELECT id,slug||'-'||n,'Option '||n,1000*n,2000*n,5 FROM products CROSS JOIN generate_series(1,2) n`);
    // Flush the GIN pending list after the synthetic bulk load before comparing plans.
    await pool.query('VACUUM ANALYZE products');
    await pool.query('ANALYZE product_variants');
  }, 60000);
  afterAll(async () => {
    await db?.onModuleDestroy();
    await pool?.end();
    if (admin) {
      if (!/^performance_test_[a-f0-9]{32}$/.test(schema)) throw new Error('Unsafe test schema');
      try {
        await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      } finally {
        await unlock?.();
        await admin.end();
      }
    }
  });
  it('keeps search/pricing/variant semantics while substantially reducing response size', async () => {
    const service = new CatalogService(db);
    const query = {
      q: 'NeedleXZ',
      limit: 6,
      offset: 0,
      sort: 'newest',
      available: '1',
      promotion: '1'
    };
    const full = await service.publicProducts(query);
    const summary = await service.publicProducts({ ...query, view: 'summary' });
    expect(summary).toHaveLength(1);
    expect(summary[0]!.variant).toEqual(full[0]!.variant);
    expect(summary[0]!.variantCount).toBe(2);
    expect(summary[0]!.variants).toEqual([]);
    expect(JSON.stringify(summary).length).toBeLessThan(JSON.stringify(full).length / 2);
    const sku = full[0]!.variants[1]!.sku;
    const bySku = await service.publicProducts({ ...query, q: sku, view: 'summary' });
    expect(bySku[0]!.variant.sku).toBe(sku);
    await pool.query('UPDATE categories SET is_visible=false WHERE id=$1', [categoryId]);
    expect(await service.publicProducts({ ...query, view: 'summary' })).toEqual([]);
    await pool.query('UPDATE categories SET is_visible=true WHERE id=$1', [categoryId]);
  });
  it('makes selective substring lookup indexable on the seeded catalogue', async () => {
    const { rows } = await pool.query(`EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON)
      SELECT id FROM products WHERE status='published' AND name ILIKE '%NeedleXZ%'`);
    const plan = JSON.stringify(rows[0]);
    expect(plan).toContain('products_name_search_idx');
  });
});
