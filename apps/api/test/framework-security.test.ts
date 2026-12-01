import { FastifyAdapter } from '@nestjs/platform-fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Exercise the actual Fastify instance selected by Nest, not only the direct dependency.
// Requests are injected in memory: no network, database, credentials or live application.
describe('Patched Fastify request-validation boundaries', () => {
  let adapter: FastifyAdapter;
  beforeEach(() => {
    adapter = new FastifyAdapter();
  });
  afterEach(async () => {
    await adapter.close();
  });

  it('enforces a boolean false body schema before reaching the handler', async () => {
    const server = adapter.getInstance();
    const handler = vi.fn(() => ({ reached: true }));
    server.post('/denied', { schema: { body: false } }, handler);
    const response = await server.inject({
      method: 'POST',
      url: '/denied',
      payload: { harmless: true }
    });
    expect(response.statusCode).toBe(400);
    expect(handler).not.toHaveBeenCalled();
  });

  it('keeps async-validated data intact when it has value and error properties', async () => {
    const server = adapter.getInstance();
    server.post(
      '/validated',
      {
        schema: {
          body: {
            $async: true,
            type: 'object',
            required: ['operation'],
            additionalProperties: false,
            properties: {
              operation: { const: 'preview' },
              value: { type: 'object' },
              error: { type: 'string' }
            }
          }
        }
      },
      (request) => request.body
    );
    const payload = {
      operation: 'preview',
      value: { operation: 'different' },
      error: 'ordinary data'
    };
    const response = await server.inject({ method: 'POST', url: '/validated', payload });
    expect(response.statusCode).toBe(200);
    expect(response.json<unknown>()).toEqual(payload);
  });

  it('enforces mixed-case header dependencies and still permits valid requests', async () => {
    const server = adapter.getInstance();
    const handler = vi.fn(() => ({ ok: true }));
    server.get(
      '/headers',
      {
        schema: {
          headers: {
            type: 'object',
            properties: { 'X-Mode': { type: 'string' }, 'X-Mode-Proof': { type: 'string' } },
            dependencies: { 'X-Mode': ['X-Mode-Proof'] }
          }
        }
      },
      handler
    );
    const invalid = await server.inject({
      method: 'GET',
      url: '/headers',
      headers: { 'x-mode': 'preview' }
    });
    expect(invalid.statusCode).toBe(400);
    expect(handler).not.toHaveBeenCalled();
    const valid = await server.inject({
      method: 'GET',
      url: '/headers',
      headers: { 'x-mode': 'preview', 'x-mode-proof': 'test-only' }
    });
    expect(valid.statusCode).toBe(200);
    expect(handler).toHaveBeenCalledOnce();
  });

  it('does not expose a private fallback through a malformed URL on a public prefix', async () => {
    const server = adapter.getInstance();
    const privateFallback = vi.fn(() => ({ private: 'must-not-leak' }));
    await server.register(
      (scope, _options, done) => {
        scope.get('/ok', () => ({ ok: true }));
        scope.setNotFoundHandler((_request, reply) => reply.code(404).send({ missing: true }));
        done();
      },
      { prefix: '/public' }
    );
    await server.register(
      (scope, _options, done) => {
        scope.get('/ok', () => ({ ok: true }));
        scope.setNotFoundHandler(
          {
            preHandler: (_request, reply, done) => {
              void reply.code(401).send({ error: 'Unauthorized' });
              done();
            }
          },
          privateFallback
        );
        done();
      },
      { prefix: '/private' }
    );
    const response = await server.inject({ method: 'PUT', url: '/public/%ZZ' });
    expect([400, 404]).toContain(response.statusCode);
    expect(response.body).not.toContain('must-not-leak');
    expect(privateFallback).not.toHaveBeenCalled();
  });
});
