import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { Pool } from 'pg';
import { ConfigService } from '@nestjs/config';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DatabaseService } from '../src/database/database.service.js';
import { CatalogService } from '../src/modules/catalog/catalog.service.js';
import { CategoryCoverService } from '../src/modules/catalog/category-cover.service.js';
import { ProductMediaStorage } from '../src/modules/catalog/media-storage.js';
import { lockIntegrationDatabase } from './integration-lock.js';

const databaseUrl = process.env.TEST_PERFORMANCE_DATABASE_URL;
describe.skipIf(!databaseUrl)('Category covers PostgreSQL upgrade and visibility', () => {
  const schema = `cover_test_${randomUUID().replaceAll('-', '')}`;
  let admin: Pool,
    pool: Pool,
    db: DatabaseService,
    catalog: CatalogService,
    covers: CategoryCoverService;
  let unlock: (() => Promise<void>) | undefined;
  let categoryId: string, productId: string, mediaId: string, actor: string;
  beforeAll(async () => {
    const url = new URL(databaseUrl!);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
      throw new Error('Localhost test database required');
    admin = new Pool({ connectionString: url.toString() });
    unlock = await lockIntegrationDatabase(admin);
    await admin.query(`CREATE SCHEMA "${schema}"`);
    url.searchParams.set('options', `-c search_path=${schema},public`);
    pool = new Pool({ connectionString: url.toString() });
    const dir = resolve(__dirname, '../../shared/migrations');
    for (const name of readdirSync(dir)
      .filter((name) => /^\d.*\.sql$/.test(name))
      .sort()) {
      if (name === '20261217010000_category_covers.sql') {
        categoryId = (
          await pool.query<{ id: string }>(
            "INSERT INTO categories(name,slug) VALUES('Synthetic covers','synthetic-covers') RETURNING id"
          )
        ).rows[0]!.id;
        productId = (
          await pool.query<{ id: string }>(
            "INSERT INTO products(category_id,name,slug,status) VALUES($1,'Synthetic product','synthetic-product','published') RETURNING id",
            [categoryId]
          )
        ).rows[0]!.id;
        await pool.query(
          "INSERT INTO product_variants(product_id,sku,name,price_millimes,stock_quantity) VALUES($1,'COVER-TEST','Standard',1000,3)",
          [productId]
        );
        mediaId = (
          await pool.query<{ id: string }>(
            'INSERT INTO product_media(product_id,object_key) VALUES($1,$2) RETURNING id',
            [productId, `${'a'.repeat(64)}.webp`]
          )
        ).rows[0]!.id;
      }
      await pool.query(readFileSync(resolve(dir, name), 'utf8'));
    }
    actor = (
      await pool.query<{ id: string }>(
        "INSERT INTO admin_users(email,display_name,password_hash,role) VALUES('cover@example.test','Cover test','synthetic','owner') RETURNING id"
      )
    ).rows[0]!.id;
    db = new DatabaseService(new ConfigService({ DATABASE_URL: url.toString() }));
    catalog = new CatalogService(db);
    covers = new CategoryCoverService(db);
    vi.spyOn(ProductMediaStorage.prototype, 'read').mockResolvedValue(
      Buffer.from('synthetic image')
    );
  }, 60000);
  afterAll(async () => {
    vi.restoreAllMocks();
    await db?.onModuleDestroy();
    await pool?.end();
    if (admin) {
      if (!/^cover_test_[a-f0-9]{32}$/.test(schema)) throw new Error('Unsafe schema');
      try {
        await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      } finally {
        await unlock?.();
        await admin.end();
      }
    }
  });
  async function category() {
    return (await catalog.categories()).find((row) => row.id === categoryId);
  }
  it('preserves existing catalogue data and automatically resolves a published product photo', async () => {
    expect(await category()).toMatchObject({ coverSource: 'automatic' });
    expect(
      (
        await pool.query<{ stock_quantity: number }>(
          'SELECT stock_quantity FROM product_variants WHERE product_id=$1',
          [productId]
        )
      ).rows[0]!.stock_quantity
    ).toBe(3);
    expect(
      (await pool.query<{ count: number }>('SELECT count(*)::int AS count FROM category_covers'))
        .rows[0]!.count
    ).toBe(0);
    expect(JSON.stringify(await catalog.categories())).not.toContain('object_key');
    expect(JSON.stringify(await catalog.categories())).not.toContain('.webp');
    expect((await covers.options(categoryId, 0)).items.map((item) => item.id)).toEqual([mediaId]);
  });
  it('keeps old category writes compatible and rejects ambiguous or dangling covers', async () => {
    const old = (
      await pool.query<{ id: string }>(
        "INSERT INTO categories(name,slug) VALUES('Old app','old-app-cover-test') RETURNING id"
      )
    ).rows[0]!.id;
    await expect(
      pool.query('INSERT INTO category_covers(category_id) VALUES($1)', [old])
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      pool.query(
        'INSERT INTO category_covers(category_id,object_key,product_media_id) VALUES($1,$2,$3)',
        [old, 'synthetic.webp', mediaId]
      )
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      pool.query('INSERT INTO category_covers(category_id,product_media_id) VALUES($1,$2)', [
        old,
        randomUUID()
      ])
    ).rejects.toMatchObject({ code: '23503' });
    await pool.query('INSERT INTO category_covers(category_id,object_key) VALUES($1,$2)', [
      old,
      'synthetic.webp'
    ]);
    await pool.query('DELETE FROM categories WHERE id=$1', [old]);
    expect(
      (await pool.query('SELECT * FROM category_covers WHERE category_id=$1', [old])).rowCount
    ).toBe(0);
  });
  it('selects only same-category published photos and audits/reset without touching product data', async () => {
    const other = (
      await pool.query<{ id: string }>(
        "INSERT INTO categories(name,slug) VALUES('Other','other-cover-test') RETURNING id"
      )
    ).rows[0]!.id;
    await expect(covers.select(other, mediaId, actor)).rejects.toMatchObject({ status: 400 });
    await covers.select(categoryId, mediaId, actor);
    expect(await category()).toMatchObject({ coverSource: 'product' });
    await covers.reset(categoryId, actor);
    expect(await category()).toMatchObject({ coverSource: 'automatic' });
    expect((await pool.query('SELECT id FROM product_media WHERE id=$1', [mediaId])).rowCount).toBe(
      1
    );
    expect(
      (
        await pool.query(
          "SELECT * FROM audit_logs WHERE entity_id=$1 AND action='category.cover_updated'",
          [categoryId]
        )
      ).rows
    ).toHaveLength(2);
  });
  it('hiding a selected product prevents cached/conditional image exposure and restores after publishing', async () => {
    await covers.select(categoryId, mediaId, actor);
    const first = await covers.image(categoryId);
    await pool.query("UPDATE products SET status='draft' WHERE id=$1", [productId]);
    expect(await category()).toMatchObject({ coverSource: null });
    await expect(covers.image(categoryId, undefined, first.etag)).rejects.toMatchObject({
      status: 404
    });
    expect((await covers.options(categoryId, 0)).items).toHaveLength(0);
    await pool.query("UPDATE products SET status='published' WHERE id=$1", [productId]);
    expect(await category()).toMatchObject({ coverSource: 'product' });
    await pool.query('UPDATE product_variants SET is_active=false WHERE product_id=$1', [
      productId
    ]);
    expect(await category()).toMatchObject({ coverSource: null });
    await pool.query('UPDATE product_variants SET is_active=true WHERE product_id=$1', [productId]);
  });
  it('uploaded covers take priority and hidden categories cannot serve even conditional requests', async () => {
    await pool.query(
      'UPDATE category_covers SET object_key=$2,product_media_id=NULL WHERE category_id=$1',
      [categoryId, `${'b'.repeat(64)}.webp`]
    );
    expect(await category()).toMatchObject({ coverSource: 'upload' });
    const first = await covers.image(categoryId);
    await pool.query('UPDATE categories SET is_visible=false WHERE id=$1', [categoryId]);
    expect(await category()).toBeUndefined();
    await expect(covers.image(categoryId, undefined, first.etag)).rejects.toMatchObject({
      status: 404
    });
    expect((await covers.image(categoryId, undefined, undefined, true)).bytes).toBeDefined();
    await pool.query('UPDATE categories SET is_visible=true WHERE id=$1', [categoryId]);
    await covers.reset(categoryId, actor);
  });
  it('moving/deleting a selected product photo falls back safely; empty categories use icons', async () => {
    await covers.select(categoryId, mediaId, actor);
    const other = (
      await pool.query<{ id: string }>("SELECT id FROM categories WHERE slug='other-cover-test'")
    ).rows[0]!.id;
    await pool.query('UPDATE products SET category_id=$2 WHERE id=$1', [productId, other]);
    expect(await category()).toMatchObject({ coverSource: null });
    await pool.query('UPDATE products SET category_id=$2 WHERE id=$1', [productId, categoryId]);
    const fallback = (
      await pool.query<{ id: string }>(
        'INSERT INTO product_media(product_id,object_key,sort_order) VALUES($1,$2,1) RETURNING id',
        [productId, `${'c'.repeat(64)}.webp`]
      )
    ).rows[0]!.id;
    await pool.query('DELETE FROM product_media WHERE id=$1', [mediaId]);
    expect(await category()).toMatchObject({ coverSource: 'automatic' });
    expect(
      (await pool.query('SELECT * FROM category_covers WHERE category_id=$1', [categoryId]))
        .rowCount
    ).toBe(0);
    await pool.query('DELETE FROM product_media WHERE id=$1', [fallback]);
    expect(await category()).toMatchObject({ coverSource: null });
  });
});
