import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { CatalogControls } from './catalog-controls';

afterEach(cleanup);

function controls(invalid = false) {
  return render(
    <CatalogControls
      action="/categories/smartphones"
      query="Téléphone"
      activeCount={2}
      invalid={invalid}
    >
      <label>
        Prix maximum
        <input name="max" type="number" defaultValue="900" />
      </label>
      <label>
        Disponible
        <input name="available" type="checkbox" value="1" defaultChecked />
      </label>
    </CatalogControls>
  );
}

it('submits search and selected filters together even when the panel is closed', () => {
  const { container } = controls();
  const form = container.querySelector('form')!;
  expect(form.getAttribute('method')).toBe('get');
  expect(form.getAttribute('action')).toBe('/categories/smartphones');
  expect(container.querySelector('details')!.open).toBe(false);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'TV' } });
  expect(Object.fromEntries(new FormData(form))).toEqual({ max: '900', available: '1', q: 'TV' });
  expect(screen.getByLabelText('Filtres, 2 actifs')).toBeTruthy();
});

it.each(['Escape', 'close button'])('closes the filters with %s and restores focus', (method) => {
  const { container } = controls();
  const details = container.querySelector('details')!;
  details.open = true;
  if (method === 'Escape')
    fireEvent.keyDown(screen.getByLabelText('Prix maximum'), { key: 'Escape' });
  else fireEvent.click(screen.getByRole('button', { name: 'Fermer les filtres' }));
  expect(details.open).toBe(false);
  expect(document.activeElement).toBe(container.querySelector('summary'));
});

it('opens the filters for server-side validation errors', () => {
  const { container } = controls(true);
  expect(container.querySelector('details')!.open).toBe(true);
});

it('reveals invalid form fields before browser validation focuses them', () => {
  const { container } = controls();
  fireEvent.invalid(screen.getByLabelText('Prix maximum'));
  expect(container.querySelector('details')!.open).toBe(true);
});
