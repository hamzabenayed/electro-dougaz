import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { Pool } from 'pg';
import { ConfigService } from '@nestjs/config';
import { Logger } from '@nestjs/common';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DatabaseService } from '../src/database/database.service.js';
import type { BoxlyClient } from '../src/modules/orders/boxly.client.js';
import { BoxlyTrackingService } from '../src/modules/orders/boxly.tracking.js';
import { ReportingService } from '../src/modules/orders/reporting.service.js';
import { OrdersService } from '../src/modules/orders/orders.service.js';
import { ReportQueryDto } from '../src/modules/orders/reporting.dto.js';
import type { SettingsService } from '../src/modules/settings/settings.service.js';
import { lockIntegrationDatabase } from './integration-lock.js';

// Explicit, localhost-only opt-in. Never read .env or use DATABASE_URL as a fallback.
const databaseUrl = process.env.TEST_BOXLY_DATABASE_URL;
describe.skipIf(!databaseUrl)('Boxly tracking PostgreSQL integration', () => {
  const schema = `boxly_test_${randomUUID().replaceAll('-', '')}`;
  let admin: Pool;
  let unlock: (() => Promise<void>) | undefined;
  let pool: Pool;
  let db: DatabaseService;
  let actor: string;
  const config = new ConfigService({ BOXLY_ENABLED: 'true' });
  const response = (reference: string) => [
    {
      reference,
      statut: 'livre',
      historique: [{ statut_apres: 'livre', created_at: '2026-04-11T14:22:00Z' }]
    }
  ];
  const worker = (
    post = vi.fn((_endpoint: string, body: { references: string[] }) =>
      Promise.resolve(response(body.references[0]!))
    )
  ) => ({
    post,
    service: new BoxlyTrackingService(db, { post } as unknown as BoxlyClient, config)
  });
  beforeAll(async () => {
    const url = new URL(databaseUrl!);
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
      throw new Error('Tracking integration tests require localhost PostgreSQL');
    if (!/^boxly_test_[a-f0-9]{32}$/.test(schema)) throw new Error('Invalid disposable schema');
    admin = new Pool({ connectionString: url.toString() });
    unlock = await lockIntegrationDatabase(admin);
    await admin.query(`CREATE SCHEMA "${schema}"`);
    url.searchParams.set('options', `-c search_path=${schema},public`);
    pool = new Pool({ connectionString: url.toString() });
    db = new DatabaseService(new ConfigService({ DATABASE_URL: url.toString() }));
    const directory = resolve(__dirname, '../../shared/migrations');
    for (const file of readdirSync(directory)
      .filter((name) => name.endsWith('.sql'))
      .sort())
      await pool.query(readFileSync(resolve(directory, file), 'utf8'));
    actor = (
      await pool.query<{ id: string }>(
        `INSERT INTO admin_users(email,display_name,password_hash,role)
       VALUES('boxly-test@example.test','Test','not-a-login-hash','owner') RETURNING id`
      )
    ).rows[0]!.id;
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    await db?.onModuleDestroy();
    await pool?.end();
    // This validated, uniquely created schema is the only deletion target.
    if (admin) {
      try {
        await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      } finally {
        await unlock?.();
        await admin.end();
      }
    }
  });
  async function seed() {
    const id = randomUUID();
    const reference = `BX${randomUUID()}`;
    await pool.query(
      `INSERT INTO orders(id,reference,customer_first_name,customer_last_name,phone,governorate,
        address,status,payment_method,subtotal_millimes,delivery_millimes,total_millimes)
       VALUES($1,$2,'Test','Only','22334455','Sfax','Fixture','confirmed','cash_on_delivery',1000,8000,9000)`,
      [id, `TEST-${id}`]
    );
    await pool.query(
      `INSERT INTO boxly_shipments(order_id,reference,state,payload,actor_user_id)
       VALUES($1,$2,'created','{}',$3)`,
      [id, reference, actor]
    );
    return { id, reference };
  }

  it('applies all migrations and claims once across two API instances', async () => {
    const { id } = await seed();
    const first = worker();
    const second = worker();
    await Promise.all([first.service.tick(), second.service.tick()]);
    expect(first.post.mock.calls.length + second.post.mock.calls.length).toBe(1);
    const order = (
      await pool.query<{ status: string; payment_status: string }>(
        'SELECT status,payment_status FROM orders WHERE id=$1',
        [id]
      )
    ).rows[0];
    expect(order).toEqual({ status: 'delivered', payment_status: 'pending' });
    expect(
      (await pool.query('SELECT * FROM order_status_history WHERE order_id=$1', [id])).rowCount
    ).toBe(1);
    expect(
      (await pool.query('SELECT * FROM stock_movements WHERE order_id=$1', [id])).rowCount
    ).toBe(0);
  });
  it('serializes manual/worker duplicate responses without duplicate history', async () => {
    const { id, reference } = await seed();
    const { service } = worker();
    await Promise.all([
      service.apply(id, response(reference)[0]!),
      service.apply(id, response(reference)[0]!)
    ]);
    expect(
      (await pool.query('SELECT * FROM order_status_history WHERE order_id=$1', [id])).rowCount
    ).toBe(1);
    expect(
      (
        await pool.query(
          "SELECT * FROM audit_logs WHERE entity_id=$1 AND action='order.status_synced_from_boxly'",
          [id]
        )
      ).rowCount
    ).toBe(1);
  });
  it('persists failure backoff, then recovers an expired claim without creating a parcel', async () => {
    const { id } = await seed();
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const failed = worker();
    failed.post.mockRejectedValueOnce(new Error('offline'));
    await failed.service.tick();
    const shipment = (
      await pool.query<{
        tracking_failures: number;
        tracking_claim: string | null;
        tracking_error_code: string | null;
        delayed: boolean;
      }>(
        `SELECT tracking_failures,tracking_claim,tracking_error_code,tracking_next_at > now() AS delayed
       FROM boxly_shipments WHERE order_id=$1`,
        [id]
      )
    ).rows[0];
    expect(shipment).toEqual({
      tracking_failures: 1,
      tracking_claim: null,
      tracking_error_code: 'unavailable_or_invalid',
      delayed: true
    });
    await pool.query(
      "UPDATE boxly_shipments SET tracking_claim=$2,tracking_next_at=now()-interval '1 second' WHERE order_id=$1",
      [id, randomUUID()]
    );
    const recovered = worker();
    await recovered.service.tick();
    expect(recovered.post).toHaveBeenCalledOnce();
    expect(
      (await pool.query<{ status: string }>('SELECT status FROM orders WHERE id=$1', [id])).rows[0]
        ?.status
    ).toBe('delivered');
  });
  it('rolls status and tracking back if the audit write fails', async () => {
    const { id, reference } = await seed();
    // A disposable-schema constraint exercises real rollback; it is removed in finally.
    await pool.query(`ALTER TABLE audit_logs ADD CONSTRAINT boxly_test_reject
      CHECK (entity_id <> '${id}'::uuid OR action <> 'order.status_synced_from_boxly')`);
    try {
      await expect(worker().service.apply(id, response(reference)[0]!)).rejects.toThrow();
      expect(
        (await pool.query<{ status: string }>('SELECT status FROM orders WHERE id=$1', [id]))
          .rows[0]?.status
      ).toBe('confirmed');
      expect(
        (
          await pool.query<{ tracking: unknown }>(
            'SELECT tracking FROM boxly_shipments WHERE order_id=$1',
            [id]
          )
        ).rows[0]?.tracking
      ).toBeNull();
      expect(
        (await pool.query('SELECT * FROM order_status_history WHERE order_id=$1', [id])).rowCount
      ).toBe(0);
    } finally {
      await pool.query('ALTER TABLE audit_logs DROP CONSTRAINT boxly_test_reject');
      await pool.query("UPDATE orders SET status='cancelled' WHERE id=$1", [id]);
    }
  });
  it('does not claim terminal orders, uncertain creations or cancellations', async () => {
    const fixtures = await Promise.all([seed(), seed(), seed()]);
    await pool.query(
      "UPDATE orders SET status='returned',updated_at=now()-interval '31 days' WHERE id=$1",
      [fixtures[0].id]
    );
    await pool.query("UPDATE boxly_shipments SET state='uncertain' WHERE order_id=$1", [
      fixtures[1].id
    ]);
    await pool.query(
      "UPDATE boxly_shipments SET cancellation_state='requested' WHERE order_id=$1",
      [fixtures[2].id]
    );
    const { service, post } = worker();
    await service.tick();
    expect(post).not.toHaveBeenCalled();
  });

  it('honors a concurrent local cancellation before applying a carrier response', async () => {
    const { id, reference } = await seed();
    const connection = await pool.connect();
    let applied: Promise<unknown> | undefined;
    try {
      await connection.query('BEGIN');
      await connection.query('SELECT id FROM orders WHERE id=$1 FOR UPDATE', [id]);
      applied = worker().service.apply(id, response(reference)[0]!);
      await connection.query("UPDATE orders SET status='cancelled' WHERE id=$1", [id]);
      await connection.query('COMMIT');
      await applied;
      expect(
        (await pool.query<{ status: string }>('SELECT status FROM orders WHERE id=$1', [id]))
          .rows[0]?.status
      ).toBe('cancelled');
      expect(
        (await pool.query('SELECT * FROM order_status_history WHERE order_id=$1', [id])).rowCount
      ).toBe(0);
    } finally {
      await connection.query('ROLLBACK');
      connection.release();
      await applied;
    }
  });

  it('archives observed events once, including legacy and subsequently omitted history', async () => {
    const { id, reference } = await seed();
    const { service } = worker();
    const older = {
      reference,
      statut: 'enleve',
      historique: [
        { statut_apres: 'en_attente', created_at: '2026-04-10T09:00:00Z' },
        { statut_apres: 'enleve', created_at: '2026-04-10T10:00:00Z' }
      ]
    };
    await pool.query('UPDATE boxly_shipments SET tracking=$2 WHERE order_id=$1', [
      id,
      JSON.stringify(older)
    ]);
    await service.apply(id, response(reference)[0]!);
    await service.apply(id, response(reference)[0]!);
    const events = await pool.query<{ status: string }>(
      'SELECT status FROM boxly_tracking_events WHERE order_id=$1 ORDER BY occurred_at',
      [id]
    );
    expect(events.rows.map((event) => event.status)).toEqual(['en_attente', 'enleve', 'livre']);
    const history = await pool.query<{ source: string }>(
      'SELECT source FROM order_status_history WHERE order_id=$1',
      [id]
    );
    expect(history.rows).toEqual([{ source: 'boxly' }]);
  });
  it('polls recent delivered orders daily without reopening them on unknown return codes', async () => {
    const { id, reference } = await seed();
    await pool.query("UPDATE orders SET status='delivered' WHERE id=$1", [id]);
    const { service, post } = worker();
    post.mockResolvedValueOnce([
      {
        reference,
        statut: 'unknown_return_status',
        historique: [
          { statut_apres: 'unknown_return_status', created_at: new Date().toISOString() }
        ]
      }
    ]);
    await service.tick();
    expect(post).toHaveBeenCalledOnce();
    const state = await pool.query<{ status: string; carrier_status: string; daily: boolean }>(
      `SELECT o.status,s.carrier_status,s.tracking_next_at > now()+interval '23 hours' AS daily
       FROM orders o JOIN boxly_shipments s ON s.order_id=o.id WHERE o.id=$1`,
      [id]
    );
    expect(state.rows[0]).toEqual({
      status: 'delivered',
      carrier_status: 'unknown_return_status',
      daily: true
    });
  });
  it('rejects duplicate finance input and delivery overrides, but preserves historical payments', async () => {
    const { id } = await seed();
    await pool.query("UPDATE orders SET status='shipped' WHERE id=$1", [id]);
    const orders = new OrdersService(db, {} as SettingsService);
    await expect(orders.updateStatus(id, 'delivered', actor)).rejects.toThrow('géré par Boxly');
    await pool.query("UPDATE orders SET status='delivered' WHERE id=$1", [id]);
    await pool.query(
      `INSERT INTO order_payment_events(order_id,kind,amount_millimes,note,actor_user_id,request_key)
      VALUES($1,'received',500,'Historical receipt',$2,$3)`,
      [id, actor, randomUUID()]
    );
    const finance = new ReportingService(db);
    await expect(
      finance.record(
        id,
        {
          kind: 'received',
          amountMillimes: 500,
          note: 'New duplicate entry',
          requestKey: randomUUID()
        },
        actor
      )
    ).rejects.toThrow('Finances gérées dans Boxly');
    expect(await finance.ledger(id)).toHaveLength(1);
    const report = (await finance.report(new ReportQueryDto())) as {
      summary: { received: number; awaitingRemittance: number; externalCount: number };
      orders: Array<{ id: string; paymentStatus: string }>;
    };
    expect(report.summary.received).toBe(0);
    expect(report.summary.awaitingRemittance).toBe(0);
    expect(report.summary.externalCount).toBeGreaterThan(0);
    expect(report.orders.find((order) => order.id === id)?.paymentStatus).toBe('external');
  });

  it.each(['carrier_status', 'tracking'])(
    'blocks preparation after external cancellation recorded in %s without changing order, stock or money',
    async (source) => {
      const { id, reference } = await seed();
      if (source === 'carrier_status') {
        // The same path used by manual and automatic tracking records cancellation without
        // treating it as a local cancellation request or restoring stock.
        await worker().service.apply(id, {
          reference,
          statut: 'annule',
          historique: [{ statut_apres: 'annule', created_at: '2026-04-12T10:00:00Z' }]
        });
      } else {
        await pool.query('UPDATE boxly_shipments SET tracking=$2 WHERE order_id=$1', [
          id,
          JSON.stringify({ reference, statut: 'annule', historique: [] })
        ]);
      }
      // Guard is not contingent on a configured/enabled carrier service.
      const orders = new OrdersService(db, {} as SettingsService);
      await expect(orders.updateStatus(id, 'preparing', actor)).rejects.toThrow(
        'Colis annulé chez Boxly'
      );
      expect(
        (await pool.query<{ status: string }>('SELECT status FROM orders WHERE id=$1', [id]))
          .rows[0]?.status
      ).toBe('confirmed');
      expect(
        (
          await pool.query<{ cancellation_state: string | null }>(
            'SELECT cancellation_state FROM boxly_shipments WHERE order_id=$1',
            [id]
          )
        ).rows[0]?.cancellation_state
      ).toBeNull();
      for (const table of ['stock_movements', 'order_payment_events', 'order_status_history'])
        expect((await pool.query(`SELECT * FROM ${table} WHERE order_id=$1`, [id])).rowCount).toBe(
          0
        );
      // A non-cancelled parcel is still eligible for shop preparation.
      await pool.query(
        "UPDATE boxly_shipments SET carrier_status='en_attente',tracking=NULL WHERE order_id=$1",
        [id]
      );
      await expect(orders.updateStatus(id, 'preparing', actor)).resolves.toMatchObject({
        status: 'preparing'
      });
      await pool.query("UPDATE orders SET status='cancelled' WHERE id=$1", [id]);
    }
  );

  it('keeps admin attribution private when exposing customer tracking', async () => {
    const { id } = await seed();
    await pool.query(
      `INSERT INTO order_status_history(order_id,to_status,actor_user_id,source)
      VALUES($1,'confirmed',$2,'admin')`,
      [id, actor]
    );
    const orders = new OrdersService(db, {} as SettingsService);
    const publicTracking = await orders.track({ reference: `TEST-${id}`, phone: '22334455' });
    expect(Object.keys(publicTracking.history[0] ?? {}).sort()).toEqual(['at', 'status']);
    expect(JSON.stringify(publicTracking)).not.toContain('boxly-test@example.test');
    const privateDetail = await orders.detail(id);
    expect(privateDetail.history[0]).toMatchObject({
      source: 'admin',
      actor: 'boxly-test@example.test'
    });
  });
});
