import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AdminBoxly } from './admin-boxly';
import type { ApiOrder } from '../lib/orders';
afterEach(cleanup);
const order = {
  status: 'pending',
  subtotalMillimes: 37500,
  totalMillimes: 45500,
  boxly: { enabled: true, codMode: 'order_total', shipment: null }
} as ApiOrder;
it('labels the city input and explains transmission and COD', () => {
  const setCity = vi.fn();
  render(<AdminBoxly order={order} city="" setCity={setCity} busy={false} refresh={vi.fn()} />);
  fireEvent.change(screen.getByLabelText(/Ville/), { target: { value: 'Sfax' } });
  expect(setCity).toHaveBeenCalledWith('Sfax');
  expect(screen.getByText(/livraison comprise/)).toBeTruthy();
});
it('shows uncertain results without offering a resend', () => {
  const refresh = vi.fn();
  render(
    <AdminBoxly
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
  fireEvent.click(screen.getByRole('button', { name: 'Actualiser Boxly' }));
  expect(refresh).toHaveBeenCalledOnce();
  expect(screen.queryByRole('button', { name: /renvoyer/i })).toBeNull();
});
it('hides the feature when disabled and no shipment exists', () => {
  const { container } = render(
    <AdminBoxly
      order={{ ...order, boxly: undefined }}
      city=""
      setCity={vi.fn()}
      busy={false}
      refresh={vi.fn()}
    />
  );
  expect(container.textContent).toBe('');
});
