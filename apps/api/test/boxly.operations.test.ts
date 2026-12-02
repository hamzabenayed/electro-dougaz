import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import type { DatabaseService } from '../src/database/database.service.js';
import { BoxlyClient } from '../src/modules/orders/boxly.client.js';
import { BoxlyOperations } from '../src/modules/orders/boxly.operations.js';
import type { BoxlyTrackingService } from '../src/modules/orders/boxly.tracking.js';
import type { BoxlyTracking } from '@electro/contracts';
import { BoxlyController } from '../src/modules/orders/boxly.controller.js';
import {
  BoxlyCancelDto,
  BoxlyLabelDto,
  BoxlyListDto
} from '../src/modules/orders/boxly.operations.dto.js';
import { parcelResponse, trackingResponse } from '../src/modules/orders/boxly.responses.js';
import { AuthGuard, type AuthenticatedRequest } from '../src/modules/auth/auth.guard.js';

const shipment = { reference: 'BX1000250', state: 'created', cancellation_state: null };
const track = {
  reference: shipment.reference,
  statut: 'en_attente',
  tentatives_livraison: 0,
  date_livraison: null,
  historique: [{ statut_apres: 'en_attente', created_at: '2026-12-01T10:00:00Z' }]
};
function setup(current = shipment) {
  const query = vi.fn().mockResolvedValue({ rows: [current] });
  const txQuery = vi
    .fn()
    .mockResolvedValue({ rows: [{ order_id: 'order-id', status: 'confirmed' }] });
  const db = {
    query,
    transaction: async (work: (tx: unknown) => Promise<unknown>) => work({ query: txQuery })
  } as unknown as DatabaseService;
  const post = vi.fn().mockResolvedValue([track]);
  const apply = vi.fn((_id: string, tracking: BoxlyTracking) => Promise.resolve(tracking));
  return {
    query,
    txQuery,
    post,
    apply,
    service: new BoxlyOperations(
      db,
      { post } as unknown as BoxlyClient,
      { apply } as unknown as BoxlyTrackingService
    )
  };
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('Boxly operations and response boundaries', () => {
  it('passes only sanitized tracking to the shared reconciliation service', async () => {
    const { service, post, query, apply } = setup();
    post.mockResolvedValue([
      {
        ...track,
        destinataire_nom: 'Private name',
        api_key: 'never expose',
        historique: [{ ...track.historique[0], notes: 'private' }]
      }
    ]);
    expect(await service.sync('order-id')).toEqual(track);
    expect(post).toHaveBeenCalledWith('suivi', { references: [shipment.reference] });
    expect(apply).toHaveBeenCalledWith('order-id', trackingResponse([track], shipment.reference));
    expect(
      query.mock.calls.every(
        ([sql]) => typeof sql === 'string' && !/UPDATE orders|stock|payment/.test(sql)
      )
    ).toBe(true);
  });
  it.each([
    { value: [] },
    { value: [{ ...track, reference: 'BXOTHER' }] },
    { value: [{ ...track, historique: [{}] }] },
    { value: [{ ...track, tentatives_livraison: -1 }] },
    { value: [{ ...track, date_livraison: 'bad date' }] }
  ])('rejects invalid or unrelated tracking $value', ({ value }) => {
    expect(() => trackingResponse(value, shipment.reference)).toThrow();
  });
  it('allows only documented parcel fields and preserves false and decimal COD', () => {
    expect(
      parcelResponse({
        reference: shipment.reference,
        cod: '45.50',
        fragile: false,
        poids: 1.2,
        secret: 'hidden',
        api_key: 'hidden',
        url: 'https://untrusted.test'
      })
    ).toEqual({ reference: shipment.reference, cod: '45.50', fragile: false, poids: 1.2 });
    expect(() => parcelResponse({ reference: shipment.reference, cod: 'NaN' })).toThrow();
    expect(() => parcelResponse({ reference: shipment.reference, fragile: 'false' })).toThrow();
  });
  it('passes exact documented list filters, reports pagination, and strips private extras', async () => {
    const { service, post } = setup();
    post.mockResolvedValue({
      data: [{ reference: shipment.reference, statut: 'livre', password: 'hidden' }],
      total: 123,
      per_page: 20,
      current_page: 1,
      last_page: 7
    });
    const filters = {
      statut: 'en_attente,livre',
      date_debut: '2026-04-01',
      date_fin: '2026-04-30',
      search: 'Ahmed',
      per_page: 20
    };
    const result = await service.list(filters);
    expect(post).toHaveBeenCalledWith('liste', filters);
    expect(result.data).toEqual([{ reference: shipment.reference, statut: 'livre' }]);
    expect(result.last_page).toBe(7);
    await expect(service.list({ date_debut: '2026-02-30' })).rejects.toThrow('Date');
    await expect(
      service.list({ date_debut: '2026-05-01', date_fin: '2026-04-01' })
    ).rejects.toThrow('Période');
  });
  it('requests the order-owned reference for bordereau, not an arbitrary client reference', async () => {
    const { service, post } = setup();
    post.mockResolvedValue({
      reference: shipment.reference,
      format: 'pdf',
      cod: '45.50',
      client_nom: 'Store'
    });
    expect(await service.label('order-id')).toMatchObject({ format: 'pdf', cod: '45.50' });
    expect(post).toHaveBeenCalledWith('bordereau', {
      reference: shipment.reference,
      format: 'pdf'
    });
    post.mockResolvedValue({ reference: 'BXOTHER', format: 'pdf' });
    await expect(service.label('order-id')).rejects.toThrow();
  });
  it('requires an associated reference and never guesses one from a customer name', async () => {
    const { service, post, query } = setup();
    query.mockResolvedValue({ rows: [{ ...shipment, reference: null }] });
    await expect(service.sync('order-id')).rejects.toThrow('Référence');
    expect(post).not.toHaveBeenCalled();
  });
  it('returns safe bordereau diagnostics without retrying or changing a shipment', async () => {
    const { service, post, query, txQuery, apply } = setup();
    post.mockResolvedValue({
      reference: shipment.reference,
      format: 'pdf',
      poids: 'invalid-weight'
    });
    await expect(service.label('order-id')).rejects.toThrow(
      /poids; attendu : positive_number; reçu : string/
    );
    expect(post).toHaveBeenCalledOnce();
    expect(post).toHaveBeenCalledWith('bordereau', {
      reference: shipment.reference,
      format: 'pdf'
    });
    expect(query).toHaveBeenCalledOnce();
    expect(query.mock.calls[0]?.[0]).toMatch(/^SELECT /);
    expect(txQuery).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
  });
  it('reads a bordereau with a decimal-string weight without writing or recreating a parcel', async () => {
    const { service, post, query, txQuery, apply } = setup();
    post.mockResolvedValue({ reference: shipment.reference, format: 'pdf', poids: '1.200' });
    await expect(service.label('order-id')).resolves.toEqual({
      reference: shipment.reference,
      format: 'pdf',
      poids: 1.2
    });
    expect(post).toHaveBeenCalledOnce();
    expect(post).toHaveBeenCalledWith('bordereau', {
      reference: shipment.reference,
      format: 'pdf'
    });
    expect(query).toHaveBeenCalledOnce();
    expect(query.mock.calls[0]?.[0]).toMatch(/^SELECT /);
    expect(txQuery).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
  });
});

describe('safe carrier cancellation', () => {
  it('checks fresh status, persists intent, cancels once, and audits confirmation separately from local stock', async () => {
    const { service, post, txQuery } = setup();
    post.mockResolvedValueOnce([track]).mockImplementationOnce(() => {
      expect(txQuery.mock.calls[1]?.[0]).toContain("cancellation_state='requested'");
      return Promise.resolve({ reference: shipment.reference, message: 'Colis annulé.' });
    });
    expect(await service.cancel('order-id', 'actor', 'Client request')).toEqual({
      cancelled: true
    });
    expect(post).toHaveBeenLastCalledWith('annuler', {
      reference: shipment.reference,
      raison: 'Client request'
    });
    expect(txQuery.mock.calls[3]?.[0]).toContain("cancellation_state='confirmed'");
    expect(
      txQuery.mock.calls.every(
        ([sql]) => typeof sql === 'string' && !/stock|UPDATE orders|payment/.test(sql)
      )
    ).toBe(true);
  });
  it('rejects a parcel already picked up without sending cancellation', async () => {
    const { service, post, txQuery } = setup();
    post.mockResolvedValue([{ ...track, statut: 'enleve' }]);
    await expect(service.cancel('order-id', 'actor')).rejects.toThrow('en_attente');
    expect(post).toHaveBeenCalledOnce();
    expect(txQuery).not.toHaveBeenCalled();
  });
  it('a losing concurrent claim cannot send the cancellation', async () => {
    const { service, post, txQuery } = setup();
    txQuery
      .mockResolvedValueOnce({ rows: [{ status: 'confirmed' }] })
      .mockResolvedValue({ rows: [] });
    await expect(service.cancel('order-id', 'actor')).rejects.toThrow('déjà');
    expect(post).toHaveBeenCalledOnce();
  });
  it('marks failed cancellation uncertain; a later click cannot resend it', async () => {
    const { service, post, query } = setup();
    post.mockResolvedValueOnce([track]).mockRejectedValueOnce(new Error('Unavailable'));
    await expect(service.cancel('order-id', 'actor')).rejects.toThrow('Unavailable');
    expect(query.mock.calls[2]?.[0]).toContain("cancellation_state='uncertain'");
    query.mockResolvedValue({ rows: [{ ...shipment, cancellation_state: 'uncertain' }] });
    await expect(service.cancel('order-id', 'actor')).rejects.toThrow('vérifier');
    expect(post).toHaveBeenCalledTimes(2);
  });
  it('returns an already confirmed cancellation without another carrier call', async () => {
    const { service, query, post } = setup();
    query.mockResolvedValue({ rows: [{ ...shipment, cancellation_state: 'confirmed' }] });
    expect(await service.cancel('order-id', 'actor')).toEqual({ cancelled: true });
    expect(post).not.toHaveBeenCalled();
  });
  it('does not unlock stock for an HTTP-success response carrying a failure message', async () => {
    const { service, post, query } = setup();
    post
      .mockResolvedValueOnce([track])
      .mockResolvedValueOnce({ reference: shipment.reference, message: 'Annulation refusée.' });
    await expect(service.cancel('order-id', 'actor')).rejects.toThrow('incohérente');
    expect(query.mock.calls[2]?.[0]).toContain("cancellation_state='uncertain'");
  });
  it('cannot cancel after a concurrent local shipment transition', async () => {
    const { service, post, txQuery } = setup();
    txQuery.mockResolvedValue({ rows: [{ status: 'shipped' }] });
    await expect(service.cancel('order-id', 'actor')).rejects.toThrow('avant expédition');
    expect(post).toHaveBeenCalledOnce();
  });
  it('protects every operation with auth and restricts cancellation to managers', () => {
    const { service } = setup();
    expect(Reflect.getMetadata('__guards__', BoxlyController)).toContain(AuthGuard);
    const controller = new BoxlyController(service);
    expect(() =>
      controller.cancel('order-id', {}, {
        admin: { id: 'actor', role: 'fulfillment' }
      } as AuthenticatedRequest)
    ).toThrow('Droits');
  });
});

describe('operation input validation', () => {
  it('rejects unknown fields, wrong formats, oversized limits and nulls', () => {
    const options = { whitelist: true, forbidNonWhitelisted: true };
    for (const body of [
      { per_page: 201 },
      { per_page: '20' },
      { statut: null },
      { page: 2 },
      { search: 'x'.repeat(121) }
    ])
      expect(validateSync(plainToInstance(BoxlyListDto, body), options).length).toBeGreaterThan(0);
    expect(
      validateSync(plainToInstance(BoxlyCancelDto, { raison: 'x'.repeat(501) }), options).length
    ).toBeGreaterThan(0);
    expect(
      validateSync(plainToInstance(BoxlyLabelDto, { format: 'url', reference: 'BXOTHER' }), options)
        .length
    ).toBeGreaterThan(0);
  });
});

describe('Boxly HTTP boundary', () => {
  const client = () =>
    new BoxlyClient(new ConfigService({ BOXLY_ENABLED: 'true', BOXLY_API_KEY: 'test-only-key' }));
  it('sends POST JSON, fixed origin, secret header and accepts 207 without exposing credentials', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{"results":[]}', { status: 207 }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await client().post('creer-lot', { colis: [] })).toEqual({ results: [] });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://delivery.boxly.tn/api/v1/colis/creer-lot',
      expect.objectContaining({
        method: 'POST',
        redirect: 'error',
        body: '{"colis":[]}',
        headers: { 'Content-Type': 'application/json', 'X-API-Key': 'test-only-key' }
      })
    );
  });
  it.each([401, 429, 500])('hides HTTP %s response bodies and does not retry', async (status) => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('private secret', { status }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(client().post('liste', {})).rejects.toThrow('Boxly indisponible');
    expect(fetchMock).toHaveBeenCalledOnce();
  });
  it('rejects oversized responses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('x'.repeat(2_000_001))));
    await expect(client().post('liste', {})).rejects.toThrow('Boxly indisponible');
  });
  it('aborts a read timeout without a retry', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, options: RequestInit) =>
          new Promise((_resolve, reject) =>
            options.signal!.addEventListener('abort', () => reject(new Error('secret')))
          )
      )
    );
    const result = client()
      .post('suivi', {})
      .catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(15001);
    expect(await result).toBeInstanceOf(Error);
    expect(((await result) as Error).message).toContain('Boxly indisponible');
  });
});
