import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { adminRequest } from '../lib/admin-api';
import type { ApiOrder } from '../lib/orders';
import { AdminOrderFinance } from './admin-order-finance';
import { OrderTraceability } from './order-traceability';
import { OrderDocument } from './order-document';
import { AdminOrderDetail } from './admin-orders';

vi.mock('../lib/admin-api', () => ({ adminRequest: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
const order: ApiOrder = {
  id: 'order',
  reference: 'ED-TEST',
  status: 'delivered',
  paymentMethod: 'cash_on_delivery',
  paymentStatus: 'pending',
  createdAt: '2026-12-01T08:00:00Z',
  customer: {
    firstName: 'Test',
    lastName: 'Only',
    phone: '22334455',
    address: 'Fixture',
    governorate: 'Sfax'
  },
  subtotalMillimes: 1000,
  deliveryMillimes: 8000,
  totalMillimes: 9000,
  boxly: {
    enabled: true,
    codMode: 'order_total',
    shipment: {
      state: 'created',
      reference: 'BXTEST',
      carrierStatus: 'livre',
      errorCode: null,
      city: 'Sfax',
      cod: '9',
      updatedAt: '2026-12-01T08:01:00Z',
      eventHistory: [
        {
          id: 'old',
          reference: 'BXTEST',
          status: 'enleve',
          occurredAt: '2026-12-01T09:00:00Z',
          observedAt: '2026-12-01T09:05:00Z'
        },
        {
          id: 'new',
          reference: 'BXTEST',
          status: 'livre',
          occurredAt: '2026-12-01T10:00:00Z',
          observedAt: '2026-12-01T10:05:00Z'
        }
      ],
      tracking: {
        reference: 'BXTEST',
        statut: 'livre',
        historique: [{ statut_apres: 'livre', created_at: '2026-12-01T10:00:00Z' }]
      }
    }
  }
};
it('keeps archived events omitted by the latest response and deduplicates snapshot events', () => {
  render(
    <OrderTraceability
      order={{
        ...order,
        history: [{ status: 'delivered', at: '2026-12-01T10:00:00Z', source: 'boxly' }]
      }}
      payments={[]}
    />
  );
  expect(screen.getByText('Colis : enleve')).toBeTruthy();
  expect(screen.getAllByText('Colis : livre')).toHaveLength(1);
  expect(screen.getByText('Système — synchronisation Boxly')).toBeTruthy();
  expect(screen.getAllByText(/Archivé dans notre plateforme/)).toHaveLength(2);
});
it.each(['carrierStatus', 'tracking'] as const)(
  'blocks preparation from external cancellation in %s even if local cancellation was never requested',
  async (source) => {
    const shipment = order.boxly!.shipment!;
    const cancelled: ApiOrder = {
      ...order,
      status: 'confirmed',
      boxly: {
        ...order.boxly!,
        enabled: false,
        shipment: {
          ...shipment,
          cancellationState: null,
          carrierStatus: source === 'carrierStatus' ? 'annule' : null,
          tracking:
            source === 'tracking'
              ? { reference: shipment.reference!, statut: 'annule', historique: [] }
              : null
        }
      }
    };
    vi.mocked(adminRequest).mockImplementation((path) =>
      Promise.resolve(path.endsWith('/payments') ? [] : cancelled)
    );
    render(<AdminOrderDetail id={order.id} />);
    const prepare = await screen.findByRole<HTMLButtonElement>('button', {
      name: 'En préparation'
    });
    expect(prepare.disabled).toBe(true);
    expect(screen.getByText(/La mise en préparation est bloquée/)).toBeTruthy();
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Annulée' }).disabled
    ).toBe(true);
    expect(
      vi.mocked(adminRequest).mock.calls.every(([, init]) => !init?.method || init.method === 'GET')
    ).toBe(true);
  }
);

it('makes Boxly finances read-only while retaining old payment records', async () => {
  vi.mocked(adminRequest).mockResolvedValue([
    {
      id: 'entry',
      kind: 'received',
      amountMillimes: 500,
      note: 'Old receipt',
      actor: 'manager@example.test',
      createdAt: '2026-12-01T11:00:00Z'
    }
  ]);
  render(<AdminOrderFinance order={order} />);
  await screen.findByText('Old receipt');
  expect(screen.queryByRole('button', { name: 'Enregistrer le mouvement' })).toBeNull();
  expect(screen.queryByLabelText('Mouvement')).toBeNull();
  expect(screen.getByRole('link', { name: 'Ouvrir Boxly' }).getAttribute('href')).toBe(
    'https://delivery.boxly.tn/'
  );
  expect(screen.getByText(/conservées en lecture seule/)).toBeTruthy();
  expect(adminRequest).toHaveBeenCalledExactlyOnceWith('/admin/orders/order/payments');
});
it('does not turn missing Boxly finance into a zero-money claim', async () => {
  vi.mocked(adminRequest).mockResolvedValue([]);
  render(<AdminOrderFinance order={order} />);
  await screen.findByText(/Cela ne signifie pas que Boxly n’a rien encaissé/);
  expect(document.querySelector('.report-metrics')).toBeNull();
});
it('retains manual finance for orders without a Boxly shipment', async () => {
  vi.mocked(adminRequest).mockResolvedValue([]);
  render(<AdminOrderFinance order={{ ...order, boxly: undefined }} />);
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Enregistrer le mouvement' })).toBeTruthy()
  );
  expect(screen.getByLabelText('Mouvement')).toBeTruthy();
});
it('never prints an inferred remaining COD balance for a Boxly order or bulk document', () => {
  render(<OrderDocument order={{ ...order, boxly: undefined, carrierManaged: true }} />);
  expect(screen.queryByText('Reste à collecter')).toBeNull();
  expect(screen.getByText('À vérifier dans Boxly — non fourni par l’API')).toBeTruthy();
});
