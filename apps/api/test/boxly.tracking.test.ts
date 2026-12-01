import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { Logger } from '@nestjs/common';
import type { BoxlyTracking } from '@electro/contracts';
import type { DatabaseService } from '../src/database/database.service.js';
import type { BoxlyClient } from '../src/modules/orders/boxly.client.js';
import {
  BoxlyTrackingService,
  boxlyOrderStatus,
  boxlyEventAt
} from '../src/modules/orders/boxly.tracking.js';
import { validateEnvironment } from '../src/config/environment.js';

const reference = 'BX1000250';
const at = '2026-04-11T14:22:00Z';
function tracking(statut = 'livre', timestamp = at): BoxlyTracking {
  return { reference, statut, historique: [{ statut_apres: statut, created_at: timestamp }] };
}
function setup(status = 'confirmed', configOverrides: Record<string, unknown> = {}) {
  const row = {
    reference,
    state: 'created',
    cancellation_state: null as string | null,
    tracking_claim: 'claim' as string | null,
    carrier_event_at: null as Date | null,
    tracking: null as BoxlyTracking | null
  };
  const order = { status };
  const txQuery = vi.fn((sql: string, args: unknown[] = []) => {
    if (sql.startsWith('SELECT status')) return Promise.resolve({ rows: [{ ...order }] });
    if (sql.includes('SELECT reference,state')) return Promise.resolve({ rows: [row] });
    if (sql.startsWith('UPDATE orders SET')) order.status = String(args[1]);
    if (sql.includes('SET tracking=$2')) {
      row.tracking = JSON.parse(String(args[1])) as BoxlyTracking;
      row.carrier_event_at = args[3] as Date | null;
      row.tracking_claim = null;
    }
    return Promise.resolve({ rows: [] });
  });
  const query = vi
    .fn<
      (
        sql: string,
        args?: unknown[]
      ) => Promise<{ rows: Array<{ order_id: string; reference: string }> }>
    >()
    .mockResolvedValue({ rows: [] });
  const transaction = vi.fn(async (work: (tx: unknown) => Promise<unknown>) =>
    work({ query: txQuery })
  );
  const db = { query, transaction } as unknown as DatabaseService;
  const post = vi.fn().mockResolvedValue([tracking()]);
  const service = new BoxlyTrackingService(
    db,
    { post } as unknown as BoxlyClient,
    new ConfigService({ BOXLY_ENABLED: 'true', ...configOverrides })
  );
  return { service, post, query, txQuery, transaction, row, order };
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('documented Boxly status mapping', () => {
  it.each(['confirmed', 'preparing', 'shipped', 'delivery_failed'])(
    'delivers an active %s order',
    (status) => {
      expect(boxlyOrderStatus(status, 'livre')).toBe('delivered');
    }
  );
  it.each(['pending', 'awaiting_payment', 'payment_failed', 'cancelled', 'returned', 'delivered'])(
    'never reopens or advances protected status %s',
    (status) => {
      expect(boxlyOrderStatus(status, 'livre')).toBeUndefined();
      expect(boxlyOrderStatus(status, 'enleve')).toBeUndefined();
    }
  );
  it('maps pickup only before dispatch and never guesses other carrier states', () => {
    expect(boxlyOrderStatus('preparing', 'enleve')).toBe('shipped');
    for (const carrier of ['en_attente', 'retour', 'annule', 'refuse', 'inconnu'])
      expect(boxlyOrderStatus('shipped', carrier)).toBeUndefined();
    expect(boxlyOrderStatus('delivery_failed', 'enleve')).toBeUndefined();
  });
  it('rejects contradictory/future events and handles unordered history', () => {
    expect(() =>
      boxlyEventAt({ ...tracking(), historique: tracking('enleve').historique })
    ).toThrow();
    expect(() =>
      boxlyEventAt(tracking('livre', new Date(Date.now() + 600_000).toISOString()))
    ).toThrow();
    expect(boxlyEventAt({ ...tracking(), historique: [] })).toBeUndefined();
    expect(
      boxlyEventAt({
        ...tracking(),
        historique: [
          ...tracking().historique,
          ...tracking('enleve', '2026-04-10T10:00:00Z').historique
        ]
      })
    ).toBe(Date.parse(at));
  });
});

describe('atomic tracking reconciliation', () => {
  it('updates status/history/audit once without touching payment, stock or parcel creation', async () => {
    const { service, txQuery, order } = setup();
    await service.apply('order', tracking());
    await service.apply('order', tracking());
    expect(order.status).toBe('delivered');
    const writes = txQuery.mock.calls.filter(([sql]) => sql.startsWith('UPDATE orders'));
    expect(writes).toHaveLength(1);
    expect(
      txQuery.mock.calls.filter(([sql]) => sql.includes('INSERT INTO order_status_history'))
    ).toHaveLength(1);
    expect(
      txQuery.mock.calls.find(([sql]) => sql.includes('INSERT INTO order_status_history'))?.[1]
    ).toEqual(['order', 'confirmed', 'delivered', new Date(at)]);
    expect(txQuery.mock.calls.some(([sql]) => sql.includes('order.status_synced_from_boxly'))).toBe(
      true
    );
    expect(
      txQuery.mock.calls.some(([sql]) => /stock|payment|INSERT INTO boxly_shipments/.test(sql))
    ).toBe(false);
    expect(txQuery.mock.calls[0]?.[0]).toContain('orders WHERE id=$1 FOR UPDATE');
    expect(txQuery.mock.calls[1]?.[0]).toContain('boxly_shipments WHERE order_id=$1 FOR UPDATE');
  });
  it.each(['requested', 'confirmed', 'uncertain'])(
    'does not advance during cancellation %s',
    async (state) => {
      const { service, row, order } = setup();
      row.cancellation_state = state;
      await service.apply('order', tracking());
      expect(order.status).toBe('confirmed');
    }
  );
  it('does not advance uncertain creation or a disabled automatic integration', async () => {
    const uncertain = setup();
    uncertain.row.state = 'uncertain';
    await uncertain.service.apply('order', tracking());
    expect(uncertain.order.status).toBe('confirmed');
    const disabled = setup('confirmed', { BOXLY_TRACKING_ENABLED: 'false' });
    await disabled.service.apply('order', tracking());
    expect(disabled.order.status).toBe('confirmed');
  });
  it('saves unknown/missing-history statuses without inventing order transitions', async () => {
    const { service, order, row } = setup();
    await service.apply('order', tracking('unknown_carrier_status'));
    expect(row.tracking?.statut).toBe('unknown_carrier_status');
    expect(order.status).toBe('confirmed');
    const empty = setup();
    await empty.service.apply('order', { ...tracking(), historique: [] });
    expect(empty.order.status).toBe('confirmed');
  });
  it('keeps a newer snapshot when a slow request returns an older event', async () => {
    const { service, row, order, txQuery } = setup('shipped');
    row.tracking = tracking('enleve', '2026-04-12T10:00:00Z');
    row.carrier_event_at = new Date('2026-04-12T10:00:00Z');
    expect(await service.apply('order', tracking())).toEqual(row.tracking);
    expect(order.status).toBe('shipped');
    expect(txQuery.mock.calls.some(([sql]) => sql.includes('stale_response'))).toBe(true);
  });
  it('protects legacy watermarks and conflicting equal-time snapshots', async () => {
    const { service, row, order } = setup('shipped');
    row.tracking = tracking('enleve');
    expect(await service.apply('order', tracking())).toEqual(row.tracking);
    expect(order.status).toBe('shipped');
  });
  it('rejects changed references and discards expired worker claims', async () => {
    const { service, row, txQuery } = setup();
    await service.apply('order', tracking(), 'old-claim');
    expect(txQuery).toHaveBeenCalledTimes(2);
    row.reference = 'BXOTHER';
    await expect(service.apply('order', tracking())).rejects.toThrow('Référence');
  });
  it('lets transaction failures propagate rather than recording partial success', async () => {
    const { service, txQuery } = setup();
    txQuery.mockImplementation((sql) => {
      if (sql.startsWith('SELECT status'))
        return Promise.resolve({ rows: [{ status: 'confirmed' }] });
      throw new Error('database unavailable');
    });
    await expect(service.apply('order', tracking())).rejects.toThrow('database unavailable');
  });
});

describe('durable automatic tracking worker', () => {
  it('claims only active verified shipments, calls tracking only, and applies the lease token', async () => {
    const { service, query, post } = setup();
    const apply = vi.spyOn(service, 'apply').mockResolvedValue(tracking());
    query.mockResolvedValueOnce({ rows: [{ order_id: 'order', reference }] });
    await service.tick();
    expect(query.mock.calls[0]?.[0]).toContain('FOR UPDATE OF s SKIP LOCKED LIMIT 10');
    expect(query.mock.calls[0]?.[0]).toContain("s.state='created'");
    expect(query.mock.calls[0]?.[0]).toContain('s.cancellation_state IS NULL');
    expect(post).toHaveBeenCalledExactlyOnceWith('suivi', { references: [reference] });
    expect(apply).toHaveBeenCalledWith('order', tracking(), query.mock.calls[0]?.[1]?.[0]);
  });
  it('backs off errors, strips sensitive responses, and continues other jobs', async () => {
    const { service, query, post } = setup();
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const apply = vi.spyOn(service, 'apply').mockResolvedValue(tracking());
    query.mockResolvedValueOnce({
      rows: [
        { order_id: 'first', reference },
        { order_id: 'second', reference }
      ]
    });
    post
      .mockRejectedValueOnce(new Error('secret-key private-customer'))
      .mockResolvedValueOnce([{ ...tracking(), api_key: 'hidden', destinataire_nom: 'private' }]);
    await service.tick();
    expect(query.mock.calls[1]?.[0]).toContain("tracking_error_code='unavailable_or_invalid'");
    expect(query.mock.calls[1]?.[0]).toContain('LEAST(3600');
    expect(apply).toHaveBeenCalledExactlyOnceWith('second', tracking(), expect.any(String));
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/secret-key|private-customer/);
  });
  it('retries malformed/reference-mismatched responses without applying them', async () => {
    const { service, query, post } = setup();
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const apply = vi.spyOn(service, 'apply');
    query.mockResolvedValueOnce({ rows: [{ order_id: 'order', reference }] });
    post.mockResolvedValue([{ ...tracking(), reference: 'BXWRONG' }]);
    await service.tick();
    expect(apply).not.toHaveBeenCalled();
    expect(query).toHaveBeenCalledTimes(2);
  });
  it('does not overlap ticks and stops scheduling on shutdown', async () => {
    vi.useFakeTimers();
    const { service, query } = setup();
    let resolve!: (value: { rows: [] }) => void;
    query.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      })
    );
    service.onModuleInit();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(query).toHaveBeenCalledOnce();
    resolve({ rows: [] });
    await service.onModuleDestroy();
    query.mockClear();
    await vi.advanceTimersByTimeAsync(60_000);
    await service.tick();
    expect(query).not.toHaveBeenCalled();
  });
  it.each([{ BOXLY_ENABLED: 'false' }, { BOXLY_TRACKING_ENABLED: 'false' }])(
    'does not poll when disabled: %j',
    async (config) => {
      const { service, query, post } = setup('confirmed', config);
      service.onModuleInit();
      await service.tick();
      expect(query).not.toHaveBeenCalled();
      expect(post).not.toHaveBeenCalled();
      await service.onModuleDestroy();
    }
  );
  it('validates interval bounds and defaults', () => {
    const base = { DATABASE_URL: 'postgresql://local/test', CORS_ORIGINS: 'http://localhost:3000' };
    expect(validateEnvironment(base).BOXLY_TRACKING_INTERVAL_SECONDS).toBe(300);
    expect(validateEnvironment(base).BOXLY_TRACKING_ENABLED).toBe('true');
    for (const interval of ['NaN', '0', '-1', '59', '1.5', '86401'])
      expect(() =>
        validateEnvironment({ ...base, BOXLY_TRACKING_INTERVAL_SECONDS: interval })
      ).toThrow('INTERVAL');
    expect(() => validateEnvironment({ ...base, BOXLY_TRACKING_ENABLED: 'yes' })).toThrow(
      'ENABLED'
    );
  });
});
