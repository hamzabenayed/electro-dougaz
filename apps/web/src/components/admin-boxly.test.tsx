import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AdminBoxly } from './admin-boxly';
import type { ApiOrder } from '../lib/orders';
import { initialBoxlyDraft, boxlyFields, boxlyOptions, boxlyPreview } from '../lib/boxly';
afterEach(cleanup);
const order: ApiOrder = {
  id: 'order-id',
  reference: 'ED-TEST',
  customer: {
    firstName: 'Ahmed',
    lastName: 'Test',
    phone: '22334455',
    address: 'Rue de test',
    governorate: 'Sfax'
  },
  items: [],
  status: 'pending',
  paymentStatus: 'pending',
  paymentMethod: 'cash_on_delivery',
  deliveryMillimes: 8000,
  createdAt: '2026-12-01T10:00:00Z',
  subtotalMillimes: 37500,
  totalMillimes: 45500,
  boxly: { enabled: true, codMode: 'order_total', shipment: null }
};
const draftProps = { parcel: initialBoxlyDraft(order), setParcel: vi.fn() };
it.each(['preview', 'saved'])(
  'shows readable labels and values without technical field names in the %s payload',
  (mode) => {
    const payload = boxlyPreview(order, 'Sfax', draftProps.parcel);
    const displayedOrder: ApiOrder =
      mode === 'saved'
        ? {
            ...order,
            status: 'confirmed',
            boxly: {
              ...order.boxly!,
              shipment: {
                state: 'created',
                reference: 'BX1000250',
                carrierStatus: 'en_attente',
                errorCode: null,
                city: 'Sfax',
                cod: '45.5',
                updatedAt: '2026-12-01',
                submittedPayload: payload
              }
            }
          }
        : order;
    const { container } = render(
      <AdminBoxly
        {...draftProps}
        order={displayedOrder}
        city="Sfax"
        setCity={vi.fn()}
        busy={false}
        refresh={vi.fn()}
      />
    );
    const details = container.querySelector('.admin-boxly-payload')!;
    expect(details).not.toBeNull();
    expect(Array.from(details.querySelectorAll('dt'), (label) => label.textContent)).toEqual(
      boxlyFields.map(([, label]) => label)
    );
    expect(details.querySelector('code')).toBeNull();
    expect(Array.from(details.querySelectorAll('dd'), (value) => value.textContent)).toEqual(
      boxlyFields.map(([key]) => {
        const value = payload[key];
        return value === undefined || value === null || value === ''
          ? 'Non transmis'
          : typeof value === 'boolean'
            ? value
              ? 'Oui'
              : 'Non'
            : String(value);
      })
    );
  }
);
it('labels the city input and explains transmission and COD', () => {
  const setCity = vi.fn();
  render(
    <AdminBoxly
      {...draftProps}
      order={order}
      city=""
      setCity={setCity}
      busy={false}
      refresh={vi.fn()}
    />
  );
  fireEvent.change(screen.getByLabelText(/Ville/), { target: { value: 'Sfax' } });
  expect(setCity).toHaveBeenCalledWith('Sfax');
  expect(screen.getByText(/livraison comprise/)).toBeTruthy();
});
it('shows uncertain results without offering a resend', () => {
  const refresh = vi.fn();
  render(
    <AdminBoxly
      {...draftProps}
      order={{
        ...order,
        boxly: {
          ...order.boxly!,
          shipment: {
            state: 'uncertain',
            reference: null,
            carrierStatus: null,
            errorCode: 'network_or_timeout',
            city: 'Sfax',
            cod: '45.5',
            updatedAt: '2026-12-01'
          }
        }
      }}
      city=""
      setCity={vi.fn()}
      busy={false}
      refresh={refresh}
    />
  );
  expect(screen.getByRole('alert').textContent).toContain('Ne recréez pas');
  fireEvent.click(screen.getByRole('button', { name: 'Actualiser l’envoi' }));
  expect(refresh).toHaveBeenCalledOnce();
  expect(screen.queryByRole('button', { name: /renvoyer/i })).toBeNull();
});
it('hides the feature when disabled and no shipment exists', () => {
  const { container } = render(
    <AdminBoxly
      {...draftProps}
      order={{ ...order, boxly: undefined }}
      city=""
      setCity={vi.fn()}
      busy={false}
      refresh={vi.fn()}
    />
  );
  expect(container.textContent).toBe('');
});

it('maps optional fields without inventing weight or sending empty strings', () => {
  expect(boxlyOptions(draftProps.parcel)).toEqual({
    nb_pieces: 1,
    fragile: false,
    ouvrable: false,
    notes: 'Commande ED-TEST'
  });
  const parcel = {
    ...draftProps.parcel,
    phone2: '+216 55 443 322',
    weight: '1,2',
    pieces: '2',
    nature: ' Téléphone ',
    fragile: true,
    openable: true
  };
  expect(boxlyPreview(order, ' Sfax ', parcel)).toMatchObject({
    destinataire_telephone2: '55443322',
    poids: 1.2,
    nb_pieces: 2,
    nature: 'Téléphone',
    fragile: true,
    ouvrable: true,
    cod: 45.5,
    destinataire_ville: 'Sfax'
  });
  expect(() => boxlyOptions({ ...parcel, weight: '-1' })).toThrow();
  expect(() => boxlyOptions({ ...parcel, pieces: '1.5' })).toThrow();
});

it('shows all 14 readable field labels and accessible controls for optional details', () => {
  render(
    <AdminBoxly
      {...draftProps}
      order={order}
      city="Sfax"
      setCity={vi.fn()}
      busy={false}
      refresh={vi.fn()}
    />
  );
  expect(document.querySelectorAll('.admin-boxly-payload dt')).toHaveLength(14);
  expect(screen.getByLabelText(/Deuxième téléphone/)).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Colis fragile'));
  expect(draftProps.setParcel).toHaveBeenCalledWith(expect.objectContaining({ fragile: true }));
});

it('explains backend tracking and stale data without scheduling dashboard refreshes', () => {
  vi.useFakeTimers();
  const refresh = vi.fn();
  try {
    render(
      <AdminBoxly
        {...draftProps}
        order={{
          ...order,
          status: 'confirmed',
          boxly: {
            ...order.boxly!,
            autoTrackingEnabled: true,
            shipment: {
              state: 'created',
              reference: 'BX1000250',
              carrierStatus: 'en_attente',
              errorCode: null,
              city: 'Sfax',
              cod: '45.5',
              updatedAt: '2026-12-01',
              trackingErrorCode: 'unavailable_or_invalid'
            }
          }
        }}
        city="Sfax"
        setCity={vi.fn()}
        busy={false}
        refresh={refresh}
      />
    );
    expect(screen.getByText(/cette page ne se rafraîchit pas automatiquement/)).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('peuvent être anciennes');
    vi.advanceTimersByTime(600_000);
    expect(refresh).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});
