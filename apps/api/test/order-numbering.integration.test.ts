import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { Pool } from 'pg';
import { ConfigService } from '@nestjs/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DatabaseService } from '../src/database/database.service.js';
import { OrdersService } from '../src/modules/orders/orders.service.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { hashPassword } from '../src/modules/auth/password.js';
import type { SettingsService } from '../src/modules/settings/settings.service.js';
import { lockIntegrationDatabase } from './integration-lock.js';

const databaseUrl = process.env.TEST_BOXLY_DATABASE_URL;
describe.skipIf(!databaseUrl)('Yearly numbering and persistent sessions (PostgreSQL)', () => {
  const schema = `numbering_test_${randomUUID().replaceAll('-', '')}`;
  let admin: Pool, pool: Pool, db: DatabaseService;
  let unlock: (() => Promise<void>) | undefined;
  let variantId: string;
  const password = randomUUID();
  beforeAll(async () => {
    const url = new URL(databaseUrl!);
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
      throw new Error('Local test database required');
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
    const category = (
      await pool.query<{ id: string }>(
        "INSERT INTO categories(name,slug) VALUES('Test','test') RETURNING id"
      )
    ).rows[0]!.id;
    const product = (
      await pool.query<{ id: string }>(
        "INSERT INTO products(category_id,name,slug,status) VALUES($1,'Test','test','published') RETURNING id",
        [category]
      )
    ).rows[0]!.id;
    variantId = (
      await pool.query<{ id: string }>(
        "INSERT INTO product_variants(product_id,sku,price_millimes,stock_quantity) VALUES($1,'TEST',1000,100) RETURNING id",
        [product]
      )
    ).rows[0]!.id;
    await pool.query(
      "INSERT INTO admin_users(email,display_name,password_hash,role) VALUES('session@example.test','Test',$1,'owner')",
      [await hashPassword(password)]
    );
  });
  afterAll(async () => {
    await db?.onModuleDestroy();
    await pool?.end();
    if (admin) {
      try {
        if (!/^numbering_test_[a-f0-9]{32}$/.test(schema)) throw new Error('Unsafe schema');
        await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      } finally {
        await unlock?.();
        await admin.end();
      }
    }
  });
  const allocate = async (at: string) =>
    (await pool.query<{ reference: string }>('SELECT next_order_reference($1) AS reference', [at]))
      .rows[0]!.reference;
  it('resets exactly at midnight Tunis, not midnight UTC', async () => {
    expect(await allocate('2040-12-31T22:59:59Z')).toBe('ED-2040-000001');
    expect(await allocate('2040-12-31T22:59:59Z')).toBe('ED-2040-000002');
    expect(await allocate('2040-12-31T23:00:00Z')).toBe('ED-2041-000001');
  });
  it('allocates unique contiguous numbers during concurrent transactions', async () => {
    const references = await Promise.all(
      Array.from({ length: 20 }, () => allocate('2042-06-01T00:00:00Z'))
    );
    expect(references.sort()).toEqual(
      Array.from({ length: 20 }, (_, i) => `ED-2042-${String(i + 1).padStart(6, '0')}`)
    );
  });
  it('rolls back unused numbers and never truncates beyond six digits', async () => {
    await expect(
      db.transaction(async (client) => {
        await client.query("SELECT next_order_reference('2043-01-01')");
        throw new Error('failed checkout');
      })
    ).rejects.toThrow('failed checkout');
    expect(await allocate('2043-01-01')).toBe('ED-2043-000001');
    await pool.query('INSERT INTO order_number_counters VALUES(2044,999999)');
    expect(await allocate('2044-01-01')).toBe('ED-2044-1000000');
  });
  it('allocates once for retried checkout, preserves old references, and does not reuse cancelled numbers', async () => {
    const orders = new OrdersService(db, {
      publicSettings: () => Promise.resolve({ deliveryMillimes: 8000 })
    } as SettingsService);
    const input = {
      firstName: 'Test',
      lastName: 'Client',
      phone: '22334455',
      governorate: 'Tunis',
      address: 'Test address',
      paymentMethod: 'cash_on_delivery' as const,
      items: [{ variantId, quantity: 1 }]
    };
    const key = randomUUID();
    const [first, retry] = await Promise.all([
      orders.create(input, key),
      orders.create(input, key)
    ]);
    expect(first.reference).toBe(retry.reference);
    expect(first.reference).toMatch(/^ED-\d{4}-000001$/);
    await pool.query("UPDATE orders SET status='cancelled' WHERE id=$1", [first.id]);
    const second = await orders.create(input, randomUUID());
    expect(second.reference).toBe(first.reference.replace('000001', '000002'));
    const legacy = 'ED-2025-ABCDEF0123456789ABCDEF01';
    await pool.query('UPDATE orders SET reference=$1 WHERE id=$2', [legacy, first.id]);
    const third = await orders.create(input, randomUUID());
    expect(third.reference).toBe(first.reference.replace('000001', '000003'));
    expect(
      (
        await pool.query<{ reference: string }>('SELECT reference FROM orders WHERE id=$1', [
          first.id
        ])
      ).rows[0]!.reference
    ).toBe(legacy);
  });
  it.each([false, true])(
    'validates lifetime, hashed storage, revocation and inactive users (remember=%s)',
    async (remember) => {
      const auth = new AuthService(db);
      const started = Date.now();
      const session = await auth.login('session@example.test', password, remember);
      const lifetime = (remember ? 30 * 24 : 8) * 3600000;
      expect(Date.parse(session.expiresAt) - started).toBeGreaterThanOrEqual(lifetime);
      expect(Date.parse(session.expiresAt) - started).toBeLessThan(lifetime + 5000);
      const stored = (
        await pool.query<{ token_hash: string }>('SELECT token_hash FROM admin_sessions')
      ).rows;
      expect(stored.some((row) => row.token_hash === session.token)).toBe(false);
      expect((await auth.authenticate(session.token)).role).toBe('owner');
      await pool.query("UPDATE admin_users SET is_active=false WHERE email='session@example.test'");
      await expect(auth.authenticate(session.token)).rejects.toThrow();
      await pool.query("UPDATE admin_users SET is_active=true WHERE email='session@example.test'");
      await auth.logout(session.token);
      await expect(auth.authenticate(session.token)).rejects.toThrow();
      const expired = await auth.login('session@example.test', password, remember);
      await pool.query("UPDATE admin_sessions SET expires_at=now()-interval '1 second'");
      await expect(auth.authenticate(expired.token)).rejects.toThrow();
    }
  );
});
