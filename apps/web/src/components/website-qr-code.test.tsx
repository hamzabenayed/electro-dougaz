import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { WebsiteQrCode } from './website-qr-code';

afterEach(cleanup);
it('reuses the verified public website QR geometry without private order information', () => {
  const asset = readFileSync(
    resolve(process.cwd(), '../../artifacts/website-qr/electro-dougaz-qr.svg'),
    'utf8'
  );
  render(<WebsiteQrCode />);
  const qr = screen.getByRole('img', { name: 'QR code vers le site Electro Dougaz' });
  expect(qr.getAttribute('viewBox')).toBe(asset.match(/viewBox="([^"]+)"/)?.[1]);
  expect(qr.querySelector('path')?.getAttribute('d')).toBe(asset.match(/<path d="([^"]+)"/)?.[1]);
  expect(qr.querySelector('rect')?.getAttribute('fill')).toBe('#fff');
  expect(qr.innerHTML).not.toContain('/admin');
});
