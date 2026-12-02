import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiRequest } from './api';
import { adminRequest } from './admin-api';

const request = vi.fn<typeof fetch>();
beforeEach(() => {
  request.mockReset();
  request.mockImplementation(() =>
    Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }))
  );
  vi.stubGlobal('fetch', request);
});
afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});
const sentHeaders = () => new Headers(request.mock.calls[0]?.[1]?.headers);

describe('Request body and headers', () => {
  it('revalidates only public catalogue GETs, never admin or checkout requests', async () => {
    await apiRequest('/products?q=nova&view=summary');
    expect(request.mock.lastCall?.[1]?.cache).toBe('no-cache');
    await apiRequest('/admin/products');
    expect(request.mock.lastCall?.[1]?.cache).toBe('no-store');
    await apiRequest('/orders', { method: 'POST', body: '{}' });
    expect(request.mock.lastCall?.[1]?.cache).toBe('no-store');
  });
  it('bounds requests and propagates cancellation without retrying a mutation', async () => {
    vi.useFakeTimers();
    try {
      request.mockImplementation(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              const reason: unknown = init.signal?.reason;
              reject(reason instanceof Error ? reason : new Error('Aborted'));
            });
          })
      );
      const pending = apiRequest('/orders', { method: 'POST', body: '{}' });
      const rejected = expect(pending).rejects.toThrow('trop de temps');
      await vi.advanceTimersByTimeAsync(15000);
      await rejected;
      expect(request).toHaveBeenCalledOnce();
      const cancel = new AbortController();
      const read = apiRequest('/products', { signal: cancel.signal });
      const cancelled = expect(read).rejects.toBeDefined();
      cancel.abort();
      await cancelled;
    } finally {
      vi.useRealTimers();
    }
  });
  it.each(['GET', 'DELETE', 'POST'])(
    'does not label a bodyless %s request as JSON',
    async (method) => {
      await apiRequest('/test', { method, headers: { Authorization: 'Bearer test-token' } });
      expect(sentHeaders().has('Content-Type')).toBe(false);
      expect(sentHeaders().get('Authorization')).toBe('Bearer test-token');
      expect(request.mock.calls[0]?.[1]?.body).toBeUndefined();
    }
  );
  it.each([null, ''])('does not add JSON content type to an empty body (%s)', async (body) => {
    await apiRequest('/test', { method: 'DELETE', body });
    expect(sentHeaders().has('Content-Type')).toBe(false);
  });
  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('preserves JSON bodies on %s', async (method) => {
    const body = JSON.stringify({ id: 'test', quantity: 2 });
    await apiRequest('/test', { method, body });
    expect(sentHeaders().get('Content-Type')).toBe('application/json');
    expect(request.mock.calls[0]?.[1]?.body).toBe(body);
  });
  it('preserves explicit content types without case-sensitive duplicates', async () => {
    await apiRequest('/test', {
      method: 'POST',
      body: 'text',
      headers: { 'content-type': 'text/plain' }
    });
    expect(sentHeaders().get('Content-Type')).toBe('text/plain');
  });
  it.each([new FormData(), new Blob(['image'], { type: 'image/webp' })])(
    'does not override native upload body headers (%#)',
    async (body) => {
      await apiRequest('/test', { method: 'POST', body });
      expect(sentHeaders().has('Content-Type')).toBe(false);
      expect(request.mock.calls[0]?.[1]?.body).toBe(body);
    }
  );
  it.each([new Headers({ 'X-Test': 'kept' }), [['X-Test', 'kept']] as [string, string][]])(
    'preserves Headers and tuple inputs (%#)',
    async (headers) => {
      await apiRequest('/test', { headers });
      expect(sentHeaders().get('X-Test')).toBe('kept');
    }
  );
  it('handles a successful empty delete response', async () => {
    request.mockResolvedValue(new Response(null, { status: 204 }));
    await expect(apiRequest('/test', { method: 'DELETE' })).resolves.toBeUndefined();
  });
  it('retains useful API error messages and status', async () => {
    request.mockResolvedValue(
      new Response(JSON.stringify({ message: 'Photo introuvable' }), { status: 404 })
    );
    await expect(apiRequest('/test', { method: 'DELETE' })).rejects.toMatchObject({
      message: 'Photo introuvable',
      status: 404
    });
  });
});

describe('Admin request headers', () => {
  it('uses the same-origin cookie proxy without exposing bearer tokens', async () => {
    sessionStorage.setItem('electro-dougaz-admin-token', 'current-token');
    const headers = new Headers({ 'Idempotency-Key': 'retry-key', Authorization: 'Bearer old' });
    await adminRequest('/admin/test', { method: 'DELETE', headers });
    expect(request.mock.calls[0]?.[0]).toBe('/api/admin/test');
    expect(sentHeaders().has('Authorization')).toBe(false);
    expect(sentHeaders().get('X-Admin-Request')).toBe('1');
    expect(sentHeaders().get('Idempotency-Key')).toBe('retry-key');
    expect(sentHeaders().has('Content-Type')).toBe(false);
    expect(headers.get('Authorization')).toBe('Bearer old');
  });
  it('lets the server validate the HttpOnly cookie without browser storage', async () => {
    await adminRequest('/admin/test');
    expect(request).toHaveBeenCalledOnce();
  });
  it('notifies the shell when a session expires', async () => {
    const expired = vi.fn();
    window.addEventListener('admin-session-expired', expired);
    request.mockResolvedValue(
      new Response(JSON.stringify({ message: 'Expired' }), { status: 401 })
    );
    await expect(adminRequest('/admin/test')).rejects.toMatchObject({ status: 401 });
    expect(expired).toHaveBeenCalledOnce();
    window.removeEventListener('admin-session-expired', expired);
  });
});
