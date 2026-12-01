import { createHash } from 'node:crypto';
import type { FastifyReply } from 'fastify';

// Always revalidate: visibility, prices and promotion expiry are checked before a 304.
export const PUBLIC_REVALIDATE = 'public, no-cache, must-revalidate';
export const etagFor = (value: string | Buffer) =>
  `"${createHash('sha256').update(value).digest('hex')}"`;
export function matchesEtag(header: string | undefined, etag: string): boolean {
  return (header ?? '')
    .split(',')
    .some((tag) => tag.trim().replace(/^W\//, '') === etag || tag.trim() === '*');
}
export function publicJson(response: FastifyReply, data: unknown, condition?: string) {
  const body = JSON.stringify(data);
  const etag = etagFor(body);
  response.header('Cache-Control', PUBLIC_REVALIDATE).header('ETag', etag);
  if (matchesEtag(condition, etag)) return response.code(304).send();
  return response.type('application/json').send(body);
}
