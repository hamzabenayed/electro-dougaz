import 'reflect-metadata';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import sharp from 'sharp';
import type { DatabaseService } from '../src/database/database.service.js';
import { CategoryCoverService } from '../src/modules/catalog/category-cover.service.js';
import { CategoryCoverController } from '../src/modules/catalog/category-cover.controller.js';
import { CategoryCoverDto, CategoryCoverOptionsDto } from '../src/modules/catalog/catalog.dto.js';
import { ProductMediaStorage } from '../src/modules/catalog/media-storage.js';
import { AuthGuard } from '../src/modules/auth/auth.guard.js';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
function setup() {
  vi.stubEnv('MEDIA_DRIVER', 'local');
  const query = vi.fn().mockResolvedValue({ rows: [], rowCount: 0 });
  const database = {
    query,
    transaction: (work: (client: { query: typeof query }) => unknown) => work({ query })
  } as unknown as DatabaseService;
  const write = vi.spyOn(ProductMediaStorage.prototype, 'write').mockResolvedValue();
  const read = vi
    .spyOn(ProductMediaStorage.prototype, 'read')
    .mockResolvedValue(Buffer.from('image'));
  return { query, write, read, service: new CategoryCoverService(database) };
}
async function photo() {
  return {
    data: (
      await sharp({ create: { width: 3, height: 2, channels: 3, background: 'blue' } })
        .png()
        .toBuffer()
    ).toString('base64'),
    alt: ''
  };
}

describe('Category cover security and storage', () => {
  it('validates media identifiers and bounds candidate pagination', async () => {
    expect(
      await validate(
        plainToInstance(CategoryCoverDto, { mediaId: 'https://attacker.invalid/image' })
      )
    ).not.toHaveLength(0);
    for (const offset of [-1, 100001, 0.1, 'nope'])
      expect(await validate(plainToInstance(CategoryCoverOptionsDto, { offset }))).not.toHaveLength(
        0
      );
    expect(await validate(plainToInstance(CategoryCoverOptionsDto, { offset: '24' }))).toHaveLength(
      0
    );
  });
  it('guards every administrative endpoint and rejects writes from non-managers', () => {
    const service = { select: vi.fn(), upload: vi.fn(), reset: vi.fn() };
    const controller = new CategoryCoverController(service as unknown as CategoryCoverService);
    for (const method of ['options', 'adminImage', 'select', 'upload', 'reset'] as const)
      // Metadata inspection only; the method is never invoked without its receiver.
      // eslint-disable-next-line @typescript-eslint/unbound-method
      expect(Reflect.getMetadata('__guards__', controller[method])).toContain(AuthGuard);
    expect(() => controller.select('id', { mediaId: 'm' }, { headers: {} })).toThrow(
      'Droits de gestion'
    );
    expect(() => controller.upload('id', { data: 'a', alt: '' }, { headers: {} })).toThrow(
      'Droits de gestion'
    );
    expect(() => controller.reset('id', { headers: {} })).toThrow('Droits de gestion');
    expect(service.select).not.toHaveBeenCalled();
    expect(service.upload).not.toHaveBeenCalled();
    expect(service.reset).not.toHaveBeenCalled();
  });
  it('rechecks visibility before cached bytes and conditional responses', async () => {
    const { query, read, service } = setup();
    query.mockResolvedValue({ rows: [{ object_key: `${'a'.repeat(64)}.webp` }] });
    const first = await service.image('category');
    expect(await service.image('category', undefined, first.etag)).toEqual({
      etag: first.etag,
      bytes: undefined
    });
    expect(read).toHaveBeenCalledOnce();
    query.mockResolvedValue({ rows: [] });
    await expect(service.image('category', undefined, first.etag)).rejects.toMatchObject({
      status: 404
    });
    expect(read).toHaveBeenCalledOnce();
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining('c.is_visible=true'), [
      'category',
      false
    ]);
  });
  it('rejects invalid uploads and missing categories before storage', async () => {
    const { write, service } = setup();
    await expect(
      service.upload('id', { data: Buffer.from('<svg/>').toString('base64'), alt: '' }, 'actor')
    ).rejects.toMatchObject({ status: 400 });
    await expect(service.upload('missing', await photo(), 'actor')).rejects.toMatchObject({
      status: 404
    });
    expect(write).not.toHaveBeenCalled();
  });
  it('normalizes uploads, replaces only the cover and records the actor without image data', async () => {
    const { query, write, service } = setup();
    query.mockResolvedValue({ rows: [{ id: 'category' }], rowCount: 1 });
    await service.upload('category', await photo(), 'actor');
    expect((await sharp(write.mock.calls[0]![1]).metadata()).format).toBe('webp');
    expect(query).toHaveBeenNthCalledWith(2, expect.stringContaining('product_media_id=NULL'), [
      'category',
      expect.stringMatching(/^[a-f0-9]{64}\.webp$/)
    ]);
    expect(query).toHaveBeenNthCalledWith(3, expect.stringContaining('audit_logs'), [
      'actor',
      'category',
      '{"source":"upload"}'
    ]);
  });
  it('does not replace a cover when storage fails', async () => {
    const { query, write, service } = setup();
    query.mockResolvedValue({ rowCount: 1, rows: [] });
    write.mockRejectedValue(new Error('offline'));
    await expect(service.upload('category', await photo(), 'actor')).rejects.toThrow('offline');
    expect(query).toHaveBeenCalledOnce();
  });
  it('rejects unavailable or foreign-category product images', async () => {
    const { query, service } = setup();
    query.mockResolvedValueOnce({ rowCount: 1 }).mockResolvedValueOnce({ rowCount: 0 });
    await expect(service.select('category', 'foreign', 'actor')).rejects.toMatchObject({
      status: 400
    });
    expect(query).toHaveBeenCalledTimes(2);
    expect(query).toHaveBeenLastCalledWith(
      expect.stringContaining("p.category_id=$2 AND p.status='published'"),
      ['foreign', 'category']
    );
  });
  it('resets the selection without deleting storage or product photos', async () => {
    const { query, write, service } = setup();
    query.mockResolvedValue({ rowCount: 1 });
    await service.reset('category', 'actor');
    expect(query).toHaveBeenNthCalledWith(2, 'DELETE FROM category_covers WHERE category_id=$1', [
      'category'
    ]);
    expect(query.mock.calls.flat().join(' ')).not.toContain('DELETE FROM product_media');
    expect(write).not.toHaveBeenCalled();
  });
  it('paginates candidates without returning storage keys', async () => {
    const { query, service } = setup();
    query.mockResolvedValueOnce({ rowCount: 1 }).mockResolvedValueOnce({
      rows: Array.from({ length: 25 }, (_, i) => ({
        id: String(i),
        productName: 'Product',
        alt: ''
      }))
    });
    const result = await service.options('category', 24);
    expect(result.items).toHaveLength(24);
    expect(result.hasMore).toBe(true);
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining('LIMIT 25 OFFSET $2'), [
      'category',
      24
    ]);
  });
});
