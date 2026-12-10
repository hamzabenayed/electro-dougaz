import 'reflect-metadata';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../src/database/database.service.js';
import { CatalogService } from '../src/modules/catalog/catalog.service.js';
import { CatalogController } from '../src/modules/catalog/catalog.controller.js';
import type { MediaService } from '../src/modules/catalog/media.service.js';
import { AuthGuard } from '../src/modules/auth/auth.guard.js';
import type { AuthenticatedRequest } from '../src/modules/auth/auth.guard.js';
import { InventoryService } from '../src/modules/inventory/inventory.service.js';

function database() {
  const query = vi
    .fn<
      (
        sql: string,
        values: unknown[]
      ) => Promise<{ rows: Record<string, unknown>[]; rowCount?: number }>
    >()
    .mockResolvedValue({ rows: [], rowCount: 0 });
  const transaction = vi.fn((work: (client: { query: typeof query }) => Promise<unknown>) =>
    work({ query })
  );
  return { query, transaction, db: { query, transaction } as unknown as DatabaseService };
}
describe('Permanent product deletion', () => {
  it('locks identities, preserves stock evidence, deletes and audits in one transaction', async () => {
    const { query, transaction, db } = database();
    const variants = [{ id: 'variant', sku: 'TEST', name: 'Standard', stock_quantity: 3 }];
    query.mockResolvedValueOnce({ rows: [{ name: 'Test', slug: 'test' }] });
    query.mockResolvedValueOnce({ rows: variants });
    expect(await new CatalogService(db).deleteProduct('product', 'actor')).toEqual({
      id: 'product'
    });
    expect(transaction).toHaveBeenCalledOnce();
    const sql = query.mock.calls.map(([statement]) => String(statement));
    expect(sql[0]).toContain('FOR UPDATE');
    expect(sql[1]).toContain('ORDER BY id FOR UPDATE');
    expect(sql[1]).not.toContain('is_active');
    expect(sql[2]).toContain('order_items');
    expect(sql[2]).toContain('order_id IS NOT NULL');
    expect(sql[3]).toContain('UPDATE stock_movements');
    expect(sql[4]).toBe('DELETE FROM products WHERE id=$1');
    expect(sql[5]).toContain("'product.deleted'");
    expect(JSON.parse(String(query.mock.calls[5]![1][2]))).toEqual({
      name: 'Test',
      slug: 'test',
      variants
    });
    expect(query.mock.calls[5]![1].slice(0, 2)).toEqual(['actor', 'product']);
    expect(sql.join('\n')).not.toMatch(/DELETE FROM (orders|order_items|stock_movements)/);
  });
  it('rejects missing products without changing data', async () => {
    const { db, query } = database();
    await expect(new CatalogService(db).deleteProduct('missing', 'actor')).rejects.toBeInstanceOf(
      NotFoundException
    );
    expect(query).toHaveBeenCalledOnce();
  });
  it('protects every order status and inactive-variant references', async () => {
    const { db, query } = database();
    query
      .mockResolvedValueOnce({ rows: [{ name: 'Test', slug: 'test' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ exists: 1 }] });
    await expect(new CatalogService(db).deleteProduct('product', 'actor')).rejects.toBeInstanceOf(
      ConflictException
    );
    expect(query).toHaveBeenCalledTimes(3);
    expect(query.mock.calls[2]![0]).not.toMatch(/status|is_active/);
  });
  it('converts dependency races to a safe conflict, not database details', async () => {
    const { db, query } = database();
    query.mockRejectedValueOnce({ code: '23503', detail: 'private database details' });
    await expect(new CatalogService(db).deleteProduct('product', 'actor')).rejects.toThrow(
      'Ce produit est lié'
    );
  });
  it('requires authentication and manager/owner authorization before deletion', async () => {
    const remove = vi.fn();
    const controller = new CatalogController(
      { deleteProduct: remove } as unknown as CatalogService,
      {} as MediaService
    );
    // Read decorator metadata from the original method; do not invoke it unbound.
    // eslint-disable-next-line @typescript-eslint/unbound-method
    expect(Reflect.getMetadata(GUARDS_METADATA, controller.deleteProduct)).toContain(AuthGuard);
    for (const admin of [undefined, { id: 'actor', role: 'fulfillment' }]) {
      expect(() =>
        controller.deleteProduct('product', { headers: {}, admin } as AuthenticatedRequest)
      ).toThrow(ForbiddenException);
    }
    expect(remove).not.toHaveBeenCalled();
    for (const role of ['owner', 'manager']) {
      await controller.deleteProduct('product', {
        headers: {},
        admin: { id: 'actor', role }
      } as AuthenticatedRequest);
      expect(remove).toHaveBeenLastCalledWith('product', 'actor');
    }
  });
  it('keeps deleted product stock history searchable', async () => {
    const { db, query } = database();
    await new InventoryService(db).history({ q: 'TEST', direction: 'all', offset: 0 });
    expect(query.mock.calls[0]![0]).toContain('LEFT JOIN product_variants');
    expect(query.mock.calls[0]![0]).toContain('COALESCE(p.name,m.deleted_product_name)');
    expect(query.mock.calls[0]![0]).toContain('COALESCE(v.sku,m.deleted_sku)');
    expect(query.mock.calls[0]![1][0]).toBe('TEST');
  });
  it('does not reuse a deleted stock adjustment request key', async () => {
    const { db, query } = database();
    query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ current_stock: null }] });
    await expect(
      new InventoryService(db).adjust(
        { variantId: 'old', quantity: 1, note: 'Restock', requestKey: 'key' },
        'actor'
      )
    ).rejects.toThrow('supprimé');
    expect(query).toHaveBeenCalledTimes(2);
  });
});
