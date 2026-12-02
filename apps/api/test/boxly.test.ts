import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import type { DatabaseService } from '../src/database/database.service.js';
import type { SettingsService } from '../src/modules/settings/settings.service.js';
import { BoxlyService, parcelPayload } from '../src/modules/orders/boxly.service.js';
import { OrdersService } from '../src/modules/orders/orders.service.js';
import { validateEnvironment } from '../src/config/environment.js';
import type { BoxlyParcelOptions } from '@electro/contracts';
import type { BoxlyClient } from '../src/modules/orders/boxly.client.js';

const order = {
  id: 'order-id',
  reference: 'ED-1',
  status: 'pending',
  customer_first_name: 'Ahmed',
  customer_last_name: 'Ben Ali',
  phone: '22334455',
  address: 'Rue de la Liberté',
  governorate: 'Sfax',
  payment_method: 'cash_on_delivery',
  total_millimes: 45500,
  subtotal_millimes: 37500
};
const config = () =>
  new ConfigService({
    BOXLY_ENABLED: 'true',
    BOXLY_API_KEY: 'test-only-key',
    BOXLY_COD_MODE: 'order_total'
  });
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('Boxly payload and configuration', () => {
  it('maps all 14 documented fields with strict optional-field validation', () => {
    const payload = parcelPayload(order, 'Sfax', 'order_total', {
      destinataire_telephone2: '+216 55 443 322',
      poids: 1.2,
      nb_pieces: 2,
      nature: ' Téléphone ',
      notes: ' Fragile ',
      fragile: true,
      ouvrable: true
    });
    expect(Object.keys(payload)).toHaveLength(14);
    expect(payload).toMatchObject({
      destinataire_telephone2: '55443322',
      poids: 1.2,
      nb_pieces: 2,
      nature: 'Téléphone',
      notes: 'Fragile',
      fragile: true,
      ouvrable: true
    });
  });
  it.each([
    null,
    [],
    { poids: 0 },
    { poids: '1' },
    { poids: 1.2345 },
    { nb_pieces: 0 },
    { nb_pieces: 1.5 },
    { fragile: 'true' },
    { ouvrable: null },
    { destinataire_telephone2: '123' },
    { nature: ' ' },
    { notes: 'x'.repeat(2001) },
    { cod: 1 },
    { type: 'retour' }
  ])('rejects unsafe options %j', (options) => {
    expect(() =>
      parcelPayload(order, 'Sfax', 'order_total', options as unknown as BoxlyParcelOptions)
    ).toThrow();
  });
  it('maps private delivery details and converts millimes to TND without floating rounding', () => {
    expect(parcelPayload(order, ' Sfax ', 'order_total')).toEqual({
      destinataire_nom: 'Ahmed Ben Ali',
      destinataire_telephone: '22334455',
      destinataire_adresse: 'Rue de la Liberté',
      destinataire_ville: 'Sfax',
      destinataire_gouvernorat: 'Sfax',
      cod: 45.5,
      nb_pieces: 1,
      fragile: false,
      ouvrable: false,
      type: 'livraison'
    });
    expect(parcelPayload(order, 'Sfax', 'subtotal').cod).toBe(37.5);
  });
  it('rejects missing city, unknown fee convention and non-COD orders', () => {
    expect(() => parcelPayload(order, ' ', 'order_total')).toThrow();
    expect(() => parcelPayload(order, 'Sfax', '')).toThrow();
    expect(() =>
      parcelPayload({ ...order, payment_method: 'online_card' }, 'Sfax', 'order_total')
    ).toThrow();
    expect(() => parcelPayload({ ...order, total_millimes: NaN }, 'Sfax', 'order_total')).toThrow();
  });
  it('does not send blank legacy customer details and normalizes the primary phone', () => {
    expect(() => parcelPayload({ ...order, address: ' ' }, 'Sfax', 'order_total')).toThrow(
      'Coordonnées'
    );
    expect(() =>
      parcelPayload({ ...order, customer_first_name: ' ' }, 'Sfax', 'order_total')
    ).toThrow('Coordonnées');
    expect(() => parcelPayload({ ...order, phone: 'invalid' }, 'Sfax', 'order_total')).toThrow(
      'Coordonnées'
    );
    expect(
      parcelPayload({ ...order, phone: '+216 22 334 455' }, 'Sfax', 'order_total')
        .destinataire_telephone
    ).toBe('22334455');
  });
  it('requires secrets and an explicit COD convention only when enabled', () => {
    const base = { DATABASE_URL: 'test', CORS_ORIGINS: 'https://example.test' };
    expect(() => validateEnvironment(base)).not.toThrow();
    expect(() => validateEnvironment({ ...base, BOXLY_ENABLED: 'true' })).toThrow('BOXLY_API_KEY');
    expect(() =>
      validateEnvironment({ ...base, BOXLY_ENABLED: 'true', BOXLY_API_KEY: 'test' })
    ).toThrow('BOXLY_COD_MODE');
  });
});

describe('Boxly batch queue', () => {
  function batch(response: unknown) {
    const payload = parcelPayload(order, 'Sfax', 'order_total');
    const query = vi.fn().mockResolvedValue({ rows: [] });
    query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({
      rows: [
        { order_id: 'first', payload },
        { order_id: 'second', payload }
      ]
    });
    const post = vi.fn().mockResolvedValue(response);
    return {
      query,
      post,
      service: new BoxlyService({ query } as unknown as DatabaseService, config(), {
        post
      } as unknown as BoxlyClient)
    };
  }
  it('uses per-item indices (not response order) and handles HTTP 207-style partial errors', async () => {
    const { query, post, service } = batch({
      total: 2,
      created: 1,
      errors: 1,
      results: [
        { index: 1, statut: 'erreur', errors: { cod: ['private error'] } },
        { index: 0, statut: 'cree', reference: 'BX1000251', cod: '45.50' }
      ]
    });
    await service.tick();
    expect(post).toHaveBeenCalledWith('creer-lot', {
      colis: [
        parcelPayload(order, 'Sfax', 'order_total'),
        parcelPayload(order, 'Sfax', 'order_total')
      ]
    });
    expect(query.mock.calls[2]?.[1]).toEqual(['first', 'created', 'BX1000251', null]);
    expect(query.mock.calls[3]?.[1]).toEqual(['second', 'uncertain', null, 'batch_validation']);
    await service.tick();
    expect(post).toHaveBeenCalledOnce();
  });
  it('rejects duplicate indices and never guesses which order got the reference', async () => {
    const { query, service } = batch({
      total: 2,
      created: 2,
      errors: 0,
      results: [
        { index: 0, statut: 'cree', reference: 'BX1', cod: '45.50' },
        { index: 0, statut: 'cree', reference: 'BX2', cod: '45.50' }
      ]
    });
    await service.tick();
    expect(query.mock.calls[2]?.[1]).toEqual(['first', 'uncertain', null, 'batch_uncertain']);
    expect(query.mock.calls[3]?.[1]).toEqual(['second', 'uncertain', null, 'batch_uncertain']);
  });
});

function worker() {
  const query = vi.fn().mockResolvedValue({ rows: [] });
  query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({
    rows: [{ order_id: order.id, payload: parcelPayload(order, 'Sfax', 'order_total') }]
  });
  const service = new BoxlyService({ query } as unknown as DatabaseService, config());
  return { query, service };
}

describe('durable Boxly worker', () => {
  it('retains the reference but flags an incorrect COD for reconciliation', async () => {
    const { query, service } = worker();
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({ reference: 'BX1000250', statut: 'en_attente', cod: '45.49' })
          )
        )
    );
    await service.tick();
    expect(query.mock.calls[2]?.[1]).toEqual([
      order.id,
      'uncertain',
      'BX1000250',
      'en_attente',
      'cod_mismatch'
    ]);
  });
  it('sends exactly the documented POST and saves the BX reference, without changing stock or payment', async () => {
    const { query, service } = worker();
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ reference: 'BX1000250', statut: 'en_attente', cod: '45.50' }))
      );
    vi.stubGlobal('fetch', fetchMock);
    await service.tick();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0]! as [string, RequestInit];
    expect(url).toBe('https://delivery.boxly.tn/api/v1/colis/creer');
    expect(options.method).toBe('POST');
    expect(options.redirect).toBe('error');
    expect(new Headers(options.headers).get('X-API-Key')).toBe('test-only-key');
    expect(typeof options.body).toBe('string');
    expect((JSON.parse(options.body as string) as { cod: number }).cod).toBe(45.5);
    expect(query.mock.calls[2]?.[1]).toEqual([
      order.id,
      'created',
      'BX1000250',
      'en_attente',
      null
    ]);
    expect(query.mock.calls[1]?.[0]).toContain('FOR UPDATE SKIP LOCKED');
    await service.tick();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it.each([400, 401, 429, 500])(
    'marks HTTP %s uncertain without automatic retry',
    async (status) => {
      const { query, service } = worker();
      const fetchMock = vi
        .fn()
        .mockResolvedValue(new Response('private carrier error', { status }));
      vi.stubGlobal('fetch', fetchMock);
      await service.tick();
      expect(query.mock.calls[2]?.[1]).toEqual([
        order.id,
        'uncertain',
        null,
        null,
        `http_${status}`
      ]);
      await service.tick();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  );
  it('marks malformed success uncertain instead of inventing a reference', async () => {
    const { query, service } = worker();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"success":true}')));
    await service.tick();
    expect(query.mock.calls[2]?.[1]).toEqual([
      order.id,
      'uncertain',
      null,
      null,
      'invalid_response'
    ]);
  });
  it('aborts timed-out calls and does not leak exception text', async () => {
    vi.useFakeTimers();
    const { query, service } = worker();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, options: RequestInit) =>
          new Promise((_resolve, reject) => {
            options.signal!.addEventListener('abort', () => reject(new Error('secret')));
          })
      )
    );
    const task = service.tick();
    await vi.advanceTimersByTimeAsync(15001);
    await task;
    expect(query.mock.calls[2]?.[1]).toEqual([
      order.id,
      'uncertain',
      null,
      null,
      'network_or_timeout'
    ]);
  });
  it('does nothing when disabled', async () => {
    const query = vi.fn();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await new BoxlyService({ query } as unknown as DatabaseService, new ConfigService()).tick();
    expect(query).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('order confirmation coupling', () => {
  function setup(current = order) {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    query.mockResolvedValueOnce({ rows: [current] });
    const db = {
      query,
      transaction: async (work: (client: unknown) => Promise<unknown>) => work({ query })
    } as unknown as DatabaseService;
    const boxly = new BoxlyService(db, config());
    const service = new OrdersService(db, {} as SettingsService, boxly);
    return { service, query };
  }
  it('queues in the same transaction before confirmation, without calling the carrier', async () => {
    const { service, query } = setup();
    query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ ...order, status: 'confirmed' }] });
    await service.updateStatus(order.id, 'confirmed', 'actor', 'Sfax');
    expect(query.mock.calls[1]?.[0]).toContain('INSERT INTO boxly_shipments');
    expect(query.mock.calls[2]?.[0]).toContain('UPDATE orders');
  });
  it('rejects confirmation without a city before writes', async () => {
    const { service, query } = setup();
    await expect(service.updateStatus(order.id, 'confirmed', 'actor')).rejects.toThrow('Ville');
    expect(query).toHaveBeenCalledTimes(1);
  });
  it('rejects duplicate confirmation before another enqueue', async () => {
    const { service, query } = setup({ ...order, status: 'confirmed' });
    await expect(service.updateStatus(order.id, 'confirmed', 'actor', 'Sfax')).rejects.toThrow(
      'Transition'
    );
    expect(query).toHaveBeenCalledTimes(1);
  });
  it('blocks cancellation and stock restoration when a shipment exists', async () => {
    const { service, query } = setup({ ...order, status: 'confirmed' });
    query.mockResolvedValueOnce({ rows: [{ order_id: order.id }] });
    await expect(service.updateStatus(order.id, 'cancelled', 'actor')).rejects.toThrow(
      'Colis Boxly'
    );
    expect(query).toHaveBeenCalledTimes(2);
  });
  it('permits local restocking only when the shipment cancellation guard finds no active shipment', async () => {
    const { service, query } = setup({ ...order, status: 'confirmed' });
    query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ ...order, status: 'cancelled' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ variant_id: 'variant', quantity: 2 }] });
    await service.updateStatus(order.id, 'cancelled', 'actor');
    expect(query.mock.calls[1]?.[0]).toContain("cancellation_state IS DISTINCT FROM 'confirmed'");
    expect(query).toHaveBeenCalledWith(
      'UPDATE product_variants SET stock_quantity=stock_quantity+$2,updated_at=now() WHERE id=$1',
      ['variant', 2]
    );
  });
  it('blocks preparation while a carrier cancellation is underway', async () => {
    const { service, query } = setup({ ...order, status: 'confirmed' });
    query.mockResolvedValueOnce({ rows: [{ order_id: order.id }] });
    await expect(service.updateStatus(order.id, 'preparing', 'actor')).rejects.toThrow(
      'annulation engagée'
    );
    expect(query).toHaveBeenCalledTimes(2);
  });
});
