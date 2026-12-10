import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AdminProductDelete } from './admin-product-delete';
import { ApiError } from '../lib/api';

const mocks = vi.hoisted(() => ({ request: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
vi.mock('../lib/admin-api', () => ({ adminRequest: mocks.request }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mocks.replace, refresh: mocks.refresh })
}));
beforeEach(() => {
  mocks.request.mockResolvedValue({ role: 'owner' });
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
async function open() {
  fireEvent.click(
    await screen.findByRole('button', { name: 'Supprimer définitivement ce produit' })
  );
  return screen.getByRole('button', { name: 'Confirmer la suppression définitive' });
}
it('requires an explicit typed confirmation and allows cancellation without deletion', async () => {
  render(<AdminProductDelete id="product" name="Téléphone" />);
  const confirm = await open();
  expect((confirm as HTMLButtonElement).disabled).toBe(true);
  expect(document.activeElement).toBe(screen.getByLabelText('Saisissez SUPPRIMER pour confirmer'));
  fireEvent.change(screen.getByLabelText('Saisissez SUPPRIMER pour confirmer'), {
    target: { value: 'SUPPRIMER' }
  });
  expect((confirm as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Conserver le produit' }));
  expect(screen.queryByLabelText('Saisissez SUPPRIMER pour confirmer')).toBeNull();
  expect(document.activeElement).toBe(
    screen.getByRole('button', { name: 'Supprimer définitivement ce produit' })
  );
  expect(mocks.request).toHaveBeenCalledTimes(1);
});
it('deletes once and returns to the refreshed list', async () => {
  let resolve!: (value: unknown) => void;
  mocks.request.mockImplementation((path: string) =>
    path === '/admin/auth/me'
      ? Promise.resolve({ role: 'manager' })
      : new Promise((done) => {
          resolve = done;
        })
  );
  const onBusyChange = vi.fn();
  render(<AdminProductDelete id="product" name="Téléphone" onBusyChange={onBusyChange} />);
  const confirm = await open();
  fireEvent.change(screen.getByLabelText('Saisissez SUPPRIMER pour confirmer'), {
    target: { value: 'SUPPRIMER' }
  });
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  expect(mocks.request).toHaveBeenCalledTimes(2);
  expect(mocks.request).toHaveBeenLastCalledWith('/admin/products/product', { method: 'DELETE' });
  expect(onBusyChange).toHaveBeenCalledWith(true);
  await act(() => {
    resolve({ id: 'product' });
    return Promise.resolve();
  });
  expect(mocks.replace).toHaveBeenCalledWith('/admin/produits');
  expect(mocks.refresh).toHaveBeenCalledOnce();
});
it('shows a protected-history conflict without navigating and permits retry', async () => {
  mocks.request
    .mockResolvedValueOnce({ role: 'owner' })
    .mockRejectedValueOnce(new ApiError('Produit lié à une commande : utilisez Brouillon.', 409));
  const onBusyChange = vi.fn();
  render(<AdminProductDelete id="product" name="Téléphone" onBusyChange={onBusyChange} />);
  const confirm = await open();
  fireEvent.change(screen.getByLabelText('Saisissez SUPPRIMER pour confirmer'), {
    target: { value: 'SUPPRIMER' }
  });
  fireEvent.click(confirm);
  expect((await screen.findByRole('alert')).textContent).toContain('Brouillon');
  expect(mocks.replace).not.toHaveBeenCalled();
  expect(onBusyChange).toHaveBeenLastCalledWith(false);
  expect((confirm as HTMLButtonElement).disabled).toBe(false);
});
it('returns to the list when a previously deleted product is already absent', async () => {
  mocks.request
    .mockResolvedValueOnce({ role: 'owner' })
    .mockRejectedValueOnce(new ApiError('Produit introuvable', 404));
  render(<AdminProductDelete id="product" name="Téléphone" />);
  const confirm = await open();
  fireEvent.change(screen.getByLabelText('Saisissez SUPPRIMER pour confirmer'), {
    target: { value: 'SUPPRIMER' }
  });
  fireEvent.click(confirm);
  await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/admin/produits'));
});
it('hides deletion for fulfillment staff or a failed session check', async () => {
  mocks.request.mockResolvedValue({ role: 'fulfillment' });
  const { rerender } = render(<AdminProductDelete id="product" name="Téléphone" />);
  await act(async () => {});
  expect(screen.queryByRole('button')).toBeNull();
  mocks.request.mockRejectedValue(new Error('Unavailable'));
  rerender(<AdminProductDelete key="other" id="other" name="Autre" />);
  await act(async () => {});
  expect(screen.queryByRole('button')).toBeNull();
});
it('cannot start deletion while the product is being saved', async () => {
  render(<AdminProductDelete id="product" name="Téléphone" disabled />);
  expect((await screen.findByRole<HTMLButtonElement>('button')).disabled).toBe(true);
});
