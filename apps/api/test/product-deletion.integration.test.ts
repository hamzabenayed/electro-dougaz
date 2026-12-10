import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { Pool, type PoolClient } from 'pg';
import { ConfigService } from '@nestjs/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DatabaseService } from '../src/database/database.service.js';
import { CatalogService } from '../src/modules/catalog/catalog.service.js';
import { InventoryService } from '../src/modules/inventory/inventory.service.js';
import { CreateProductDto } from '../src/modules/catalog/catalog.dto.js';
import { lockIntegrationDatabase } from './integration-lock.js';

const databaseUrl = process.env.TEST_PERFORMANCE_DATABASE_URL;
describe.skipIf(!databaseUrl)('Product deletion PostgreSQL safeguards', () => {
  const schema = `deletion_test_${randomUUID().replaceAll('-', '')}`;
  let admin: Pool;
  let pool: Pool;
  let unlock: (() => Promise<void>) | undefined;
  let db: DatabaseService;
  let catalog: CatalogService;
  let categoryId: string;
  let actorId: string;
  let legacyMovement: Record<string, unknown>;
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
    catalog = new CatalogService(db);
    const directory = resolve(__dirname, '../../shared/migrations');
    for (const name of readdirSync(directory)
      .filter((name) => name.endsWith('.sql'))
      .sort()) {
      if (name === '20261210010000_product_deletion_history.sql') {
        const legacy = (
          await pool.query<{ id: string }>(
            `WITH product AS (
            INSERT INTO products(category_id,name,slug)
            SELECT id,'Pre-migration product','pre-migration-product' FROM categories WHERE slug='smartphones'
            RETURNING id
          ) INSERT INTO product_variants(product_id,sku,name,price_millimes,stock_quantity)
            SELECT id,'LEGACY-TEST','Standard',1000,3 FROM product RETURNING id`
          )
        ).rows[0]!;
        legacyMovement = (
          await pool.query<Record<string, unknown>>(
            "INSERT INTO stock_movements(variant_id,quantity_delta,reason) VALUES($1,3,'initial_stock') RETURNING *",
            [legacy.id]
          )
        ).rows[0]!;
      }
      await pool.query(readFileSync(resolve(directory, name), 'utf8'));
    }
    categoryId = (
      await pool.query<{ id: string }>("SELECT id FROM categories WHERE slug='smartphones'")
    ).rows[0]!.id;
    actorId = (
      await pool.query<{ id: string }>(
        "INSERT INTO admin_users(email,display_name,password_hash,role) VALUES('synthetic@example.test','Synthetic admin','not-a-real-password','owner') RETURNING id"
      )
    ).rows[0]!.id;
  }, 60000);
  afterAll(async () => {
    await db?.onModuleDestroy();
    await pool?.end();
    if (admin) {
      if (!/^deletion_test_[a-f0-9]{32}$/.test(schema)) throw new Error('Unsafe test schema');
      try {
        await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      } finally {
        await unlock?.();
        await admin.end();
      }
    }
  });
  async function create(price = 1000) {
    const slug = `synthetic-${randomUUID()}`;
    const result = await catalog.createProduct(
      Object.assign(new CreateProductDto(), {
        categoryId,
        name: slug,
        slug,
        sku: slug,
        priceMillimes: price,
        stockQuantity: 5,
        status: 'published'
      }),
      actorId
    );
    return { id: result.id, variantId: result.variantIds[0]!.id, slug };
  }
  async function attachOrder(
    connection: Pool | PoolClient,
    product: Awaited<ReturnType<typeof create>>
  ) {
    const order = (
      await connection.query<{ id: string }>(
        `INSERT INTO orders(reference,customer_first_name,customer_last_name,phone,governorate,address,status,payment_method,subtotal_millimes,delivery_millimes,total_millimes)
      VALUES($1,'Synthetic','Customer','00000000','Tunis','Synthetic address','cancelled','cash_on_delivery',1000,0,1000) RETURNING id`,
        [randomUUID()]
      )
    ).rows[0]!;
    await connection.query(
      `INSERT INTO order_items(order_id,product_id,variant_id,product_name,sku,unit_price_millimes,quantity,line_total_millimes)
      VALUES($1,$2,$3,'Synthetic','TEST',1000,1,1000)`,
      [order.id, product.id, product.variantId]
    );
  }
  it('upgrades an existing stock ledger without losing rows or changing balances', async () => {
    const migrated = (
      await pool.query<Record<string, unknown>>('SELECT * FROM stock_movements WHERE id=$1', [
        legacyMovement.id
      ])
    ).rows[0];
    expect(migrated).toMatchObject({
      ...legacyMovement,
      deleted_product_id: null,
      deleted_variant_id: null
    });
  });
  it('removes product associations but preserves stock evidence and shared image associations', async () => {
    const product = await create();
    const other = await create();
    await new InventoryService(db).adjust(
      { variantId: product.variantId, quantity: 2, note: 'Synthetic receipt' },
      actorId
    );
    await pool.query(
      "INSERT INTO product_media(product_id,object_key) VALUES($1,'shared-test.webp'),($2,'shared-test.webp')",
      [product.id, other.id]
    );
    await pool.query(
      'INSERT INTO product_accessories(product_id,accessory_id) VALUES($1,$2),($2,$1)',
      [product.id, other.id]
    );
    const before = (
      await pool.query<Record<string, unknown>>(
        'SELECT * FROM stock_movements WHERE variant_id=$1 ORDER BY created_at,id',
        [product.variantId]
      )
    ).rows;
    await catalog.deleteProduct(product.id, actorId);
    await expect(catalog.adminProduct(product.id)).rejects.toThrow('introuvable');
    await expect(catalog.publicProduct(product.slug)).rejects.toThrow('introuvable');
    expect(
      (await pool.query('SELECT id FROM product_variants WHERE product_id=$1', [product.id])).rows
    ).toEqual([]);
    expect(
      (await pool.query('SELECT id FROM product_media WHERE product_id=$1', [product.id])).rows
    ).toEqual([]);
    expect(
      (
        await pool.query(
          'SELECT * FROM product_accessories WHERE product_id=$1 OR accessory_id=$1',
          [product.id]
        )
      ).rows
    ).toEqual([]);
    expect(
      (await pool.query('SELECT id FROM product_media WHERE product_id=$1', [other.id])).rows
    ).toHaveLength(1);
    const after = (
      await pool.query<Record<string, unknown>>(
        'SELECT * FROM stock_movements WHERE deleted_variant_id=$1 ORDER BY created_at,id',
        [product.variantId]
      )
    ).rows;
    expect(after).toHaveLength(before.length);
    after.forEach((row, i) => {
      expect(row).toMatchObject({
        ...before[i],
        variant_id: null,
        deleted_product_id: product.id,
        deleted_variant_id: product.variantId,
        deleted_product_name: product.slug,
        deleted_variant_name: 'Standard',
        deleted_sku: product.slug.toUpperCase()
      });
    });
    expect(
      await new InventoryService(db).history({ q: product.slug, direction: 'all', offset: 0 })
    ).toHaveLength(2);
    const audit = (
      await pool.query<{
        actor_user_id: string;
        metadata: { variants: Array<{ stock_quantity: number }> };
      }>("SELECT * FROM audit_logs WHERE action='product.deleted' AND entity_id=$1", [product.id])
    ).rows[0]!;
    expect(audit.actor_user_id).toBe(actorId);
    expect(audit.metadata.variants[0]!.stock_quantity).toBe(7);
  });
  it('protects cancelled orders and inactive variants', async () => {
    const product = await create();
    await attachOrder(pool, product);
    await pool.query('UPDATE product_variants SET is_active=false WHERE id=$1', [
      product.variantId
    ]);
    await expect(catalog.deleteProduct(product.id, actorId)).rejects.toThrow('lié à une commande');
    expect(
      (await pool.query('SELECT id FROM products WHERE id=$1', [product.id])).rows
    ).toHaveLength(1);
    expect(
      (
        await pool.query<{ deleted_product_id: string | null }>(
          'SELECT deleted_product_id FROM stock_movements WHERE variant_id=$1',
          [product.variantId]
        )
      ).rows[0]!.deleted_product_id
    ).toBeNull();
  });
  it('rolls back deletion and stock snapshots if the audit insert fails', async () => {
    const product = await create();
    await expect(catalog.deleteProduct(product.id, randomUUID())).rejects.toThrow();
    expect((await catalog.adminProduct(product.id)).id).toBe(product.id);
    expect(
      (
        await pool.query(
          'SELECT variant_id,deleted_product_id FROM stock_movements WHERE variant_id=$1',
          [product.variantId]
        )
      ).rows[0]
    ).toEqual({ variant_id: product.variantId, deleted_product_id: null });
  });
  it('waits for an in-flight order and then refuses deletion', async () => {
    const product = await create();
    const connection = await pool.connect();
    let deletion: Promise<unknown> | undefined;
    try {
      await connection.query('BEGIN');
      await connection.query('SELECT id FROM product_variants WHERE id=$1 FOR UPDATE', [
        product.variantId
      ]);
      await attachOrder(connection, product);
      deletion = catalog.deleteProduct(product.id, actorId).catch((error: unknown) => error);
      await connection.query('COMMIT');
      expect(await deletion).toBeInstanceOf(Error);
      expect(
        (await pool.query('SELECT id FROM order_items WHERE product_id=$1', [product.id])).rows
      ).toHaveLength(1);
    } finally {
      await connection.query('ROLLBACK');
      connection.release();
      await deletion;
    }
  });
  it('sorts by effective selling price across pages, including promotion dates and cheaper variants', async () => {
    const first = await create(3000);
    const second = await create(2000);
    const third = await create(4000);
    await pool.query('UPDATE product_variants SET compare_at_price_millimes=9000 WHERE id=$1', [
      second.variantId
    ]);
    await pool.query("UPDATE products SET promotion_starts_at=now()+interval '1 day' WHERE id=$1", [
      second.id
    ]);
    await pool.query(
      "INSERT INTO product_variants(product_id,sku,name,price_millimes,stock_quantity) VALUES($1,$2,'Cheaper',1000,5)",
      [third.id, randomUUID()]
    );
    // Scope the synthetic price fixtures without affecting other tests.
    const name = `sort-${randomUUID()}`;
    await pool.query('UPDATE products SET name=$1 WHERE id=ANY($2::uuid[])', [
      name,
      [first.id, second.id, third.id]
    ]);
    const query = { q: name, sort: 'price_asc', limit: 2, offset: 0, view: 'summary' as const };
    const page1 = await catalog.publicProducts(query);
    const page2 = await catalog.publicProducts({ ...query, offset: 2 });
    expect([...page1, ...page2].map((p) => p.id)).toEqual([third.id, first.id, second.id]);
    expect([...page1, ...page2].map((p) => p.variant.priceMillimes)).toEqual([1000, 3000, 9000]);
  });
});
