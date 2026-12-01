import { afterEach, expect, it, vi } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import sharp from 'sharp';
import { MediaVariants } from '../src/modules/catalog/media-variants.js';
import { MediaService } from '../src/modules/catalog/media.service.js';
import { ProductMediaStorage } from '../src/modules/catalog/media-storage.js';
import { MediaQueryDto } from '../src/modules/catalog/catalog.dto.js';
import { CatalogService } from '../src/modules/catalog/catalog.service.js';
import { etagFor, matchesEtag, publicJson } from '../src/modules/catalog/public-cache.js';
import type { DatabaseService } from '../src/database/database.service.js';
import type { FastifyReply } from 'fastify';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
it('restricts image transformations to finite supported widths', async () => {
  for (const width of ['96', '320', '640', '960', '1600'])
    expect(await validate(plainToInstance(MediaQueryDto, { width }))).toHaveLength(0);
  for (const width of ['0', '999999', '-1', '200', 'NaN'])
    expect((await validate(plainToInstance(MediaQueryDto, { width }))).length).toBeGreaterThan(0);
});
it('resizes WebP, coalesces concurrent work and reuses variants', async () => {
  const bytes = await sharp({
    create: { width: 1800, height: 1200, channels: 3, background: 'red' }
  })
    .webp()
    .toBuffer();
  const read = vi.fn().mockResolvedValue(bytes);
  const cache = new MediaVariants();
  const [a, b] = await Promise.all([cache.get('image', 96, read), cache.get('image', 96, read)]);
  expect(a).toEqual(b);
  expect((await sharp(a).metadata()).width).toBe(96);
  expect(a.length).toBeLessThan(bytes.length);
  await cache.get('image', 96, read);
  expect(read).toHaveBeenCalledOnce();
});
it('bounds its LRU byte budget and does not cache failures', async () => {
  const cache = new MediaVariants(6);
  const read = vi.fn().mockResolvedValue(Buffer.from('1234'));
  await cache.get('one', undefined, read);
  await cache.get('two', undefined, read);
  await cache.get('one', undefined, read);
  expect(read).toHaveBeenCalledTimes(3);
  const failing = vi
    .fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue(Buffer.from('ok'));
  await expect(cache.get('fail', undefined, failing)).rejects.toThrow('offline');
  expect(await cache.get('fail', undefined, failing)).toEqual(Buffer.from('ok'));
});
it('limits concurrent image work and rejects overflow without starting more reads', async () => {
  const cache = new MediaVariants();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let active = 0;
  let peak = 0;
  const read = vi.fn(async () => {
    active++;
    peak = Math.max(peak, active);
    await gate;
    active--;
    return Buffer.from('image');
  });
  const tasks = Array.from({ length: 32 }, (_, i) => cache.get(`image-${i}`, undefined, read));
  expect(read).toHaveBeenCalledTimes(2);
  await expect(cache.get('overflow', undefined, read)).rejects.toMatchObject({ status: 503 });
  release();
  await Promise.all(tasks);
  expect(peak).toBe(2);
  expect(read).toHaveBeenCalledTimes(32);
  await expect(cache.get('after-draining', undefined, read)).resolves.toEqual(Buffer.from('image'));
});
it('checks visibility before cached images and 304, without re-reading storage', async () => {
  vi.stubEnv('MEDIA_DRIVER', 'local');
  const query = vi.fn().mockResolvedValue({ rows: [{ object_key: `${'a'.repeat(64)}.webp` }] });
  const read = vi
    .spyOn(ProductMediaStorage.prototype, 'read')
    .mockResolvedValue(Buffer.from('image'));
  const service = new MediaService({ query } as unknown as DatabaseService);
  const first = await service.publicImage('id');
  expect(await service.publicImage('id', undefined, first.etag)).toEqual({
    etag: first.etag,
    bytes: undefined
  });
  expect(read).toHaveBeenCalledOnce();
  query.mockResolvedValue({ rows: [] });
  await expect(service.publicImage('id', undefined, first.etag)).rejects.toMatchObject({
    status: 404
  });
  await expect(service.publicImage('id')).rejects.toMatchObject({ status: 404 });
  expect(read).toHaveBeenCalledOnce();
});
it('returns 304 only for identical public content and supports weak validators', () => {
  const reply = {
    header: vi.fn().mockReturnThis(),
    code: vi.fn().mockReturnThis(),
    type: vi.fn().mockReturnThis(),
    send: vi.fn()
  };
  const data = [{ name: 'visible', price: 100 }];
  const tag = etagFor(JSON.stringify(data));
  expect(matchesEtag(`"old", W/${tag}`, tag)).toBe(true);
  publicJson(reply as unknown as FastifyReply, data, tag);
  expect(reply.code).toHaveBeenCalledWith(304);
  reply.code.mockClear();
  publicJson(reply as unknown as FastifyReply, [], tag);
  expect(reply.code).not.toHaveBeenCalled();
  expect(reply.send).toHaveBeenLastCalledWith('[]');
});
it('uses a bounded summary projection without full image/variant aggregation', async () => {
  const query = vi.fn().mockResolvedValue({ rows: [] });
  const service = new CatalogService({ query } as unknown as DatabaseService);
  await service.publicProducts({ q: 'Nova', limit: 6, offset: 0, sort: 'newest', view: 'summary' });
  const [sql, params] = query.mock.calls[0]! as [string, unknown[]];
  expect(sql).not.toContain('jsonb_agg');
  expect(sql).toContain('AS variant_count');
  expect(sql).toContain("p.status = 'published' AND c.is_visible = true");
  expect(sql).toContain('effective_price');
  expect(params.slice(0, 4)).toEqual([null, 'Nova', 6, 0]);
});
