// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { proxyAdminRequest } from './admin-proxy';

const token = 'a'.repeat(43);
const upstream = vi.fn<typeof fetch>();
const request = (
  path: string,
  method = 'GET',
  body?: unknown,
  extra: Record<string, string> = {}
) =>
  new NextRequest(`https://shop.example/api/admin/${path}`, {
    method,
    headers: {
      'X-Admin-Request': '1',
      origin: 'https://shop.example',
      cookie: `electro-admin-session=${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...extra
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
beforeEach(() => {
  upstream.mockReset();
  vi.stubGlobal('fetch', upstream);
  vi.stubEnv('API_INTERNAL_BASE_URL', 'https://api.example/api/v1');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('Admin cookie proxy', () => {
  it('validates the public origin behind the trusted HTTPS reverse proxy', async () => {
    upstream.mockResolvedValue(new Response(null, { status: 204 }));
    const proxied = new NextRequest('http://web:3000/api/admin/auth/logout', {
      method: 'POST',
      headers: {
        host: 'shop.example',
        'x-forwarded-proto': 'https',
        origin: 'https://shop.example',
        'X-Admin-Request': '1',
        cookie: `electro-admin-session=${token}`
      }
    });
    expect((await proxyAdminRequest(proxied, ['auth', 'logout'])).status).toBe(204);
  });
  it('does not trust X-Forwarded-Host to authorize an attacker origin', async () => {
    const unsafe = request('auth/logout', 'POST', undefined, {
      host: 'shop.example',
      'x-forwarded-host': 'attacker.example',
      origin: 'https://attacker.example'
    });
    expect((await proxyAdminRequest(unsafe, ['auth', 'logout'])).status).toBe(403);
    expect(upstream).not.toHaveBeenCalled();
  });
  it('routes the VPS admin gateway to Next.js without changing the versioned API route', () => {
    const nginx = readFileSync(
      resolve(__dirname, '../../../../infrastructure/nginx/nginx.conf'),
      'utf8'
    );
    expect(nginx).toMatch(/location \/api\/admin\/\s*\{[^}]*proxy_pass http:\/\/web;/);
    expect(nginx).toMatch(/location \/api\/\s*\{[^}]*proxy_pass http:\/\/api;/);
  });
  it('rejects oversized bodies even without Content-Length', async () => {
    const response = await proxyAdminRequest(
      request('products/test/images', 'POST', { data: 'x'.repeat(8 * 1024 * 1024) }),
      ['products', 'test', 'images']
    );
    expect(response.status).toBe(413);
    expect(upstream).not.toHaveBeenCalled();
  });
  it.each([true, false])(
    'sets an HttpOnly cookie, persistence=%s, without leaking the token',
    async (rememberMe) => {
      upstream.mockResolvedValue(
        new Response(
          JSON.stringify({
            token,
            expiresAt: new Date(Date.now() + 30 * 86400000).toISOString(),
            user: { role: 'owner' }
          })
        )
      );
      const response = await proxyAdminRequest(request('auth/login', 'POST', { rememberMe }), [
        'auth',
        'login'
      ]);
      const cookie = response.headers.get('set-cookie')!;
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('SameSite=strict');
      expect(cookie.includes('Max-Age=')).toBe(rememberMe);
      expect(await response.text()).not.toContain(token);
      expect(response.headers.get('cache-control')).toContain('no-store');
    }
  );
  it('authenticates after reopening without any browser-stored bearer', async () => {
    upstream.mockResolvedValue(new Response('{"role":"owner"}'));
    const response = await proxyAdminRequest(request('auth/me'), ['auth', 'me']);
    expect(response.status).toBe(200);
    expect(new Headers(upstream.mock.calls[0]?.[1]?.headers).get('Authorization')).toBe(
      `Bearer ${token}`
    );
    expect(upstream.mock.calls[0]?.[0]).toBe('https://api.example/api/v1/admin/auth/me');
  });
  it.each([
    ['POST', 'https://attacker.example', '1'],
    ['POST', 'null', '1'],
    ['GET', 'https://shop.example', '']
  ])('rejects unsafe %s requests', async (method, origin, header) => {
    const response = await proxyAdminRequest(
      request('auth/logout', method, undefined, { origin, 'X-Admin-Request': header }),
      ['auth', 'logout']
    );
    expect(response.status).toBe(403);
    expect(upstream).not.toHaveBeenCalled();
  });
  it('rejects missing cookies and traversal paths before contacting the API', async () => {
    expect(
      (await proxyAdminRequest(request('orders', 'GET', undefined, { cookie: '' }), ['orders']))
        .status
    ).toBe(401);
    expect((await proxyAdminRequest(request('orders'), ['..', 'orders'])).status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });
  it.each([401, 204])('removes revoked/expired sessions on %s', async (status) => {
    upstream.mockResolvedValue(new Response(null, { status }));
    const response = await proxyAdminRequest(request('auth/logout', 'POST'), ['auth', 'logout']);
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
  });
  it('preserves uploads and does not forward browser cookies or arbitrary headers upstream', async () => {
    upstream.mockResolvedValue(new Response('{}'));
    await proxyAdminRequest(
      request(
        'products/test/images',
        'POST',
        { image: 'fixture' },
        {
          authorization: 'Bearer attacker',
          'x-extra-secret': 'private',
          'Idempotency-Key': 'retry-key'
        }
      ),
      ['products', 'test', 'images']
    );
    const headers = new Headers(upstream.mock.calls[0]?.[1]?.headers);
    expect(headers.get('authorization')).toBe(`Bearer ${token}`);
    expect(headers.has('cookie')).toBe(false);
    expect(headers.has('x-extra-secret')).toBe(false);
    expect(headers.get('Idempotency-Key')).toBe('retry-key');
    expect(upstream.mock.calls[0]?.[1]?.body).toBeInstanceOf(ArrayBuffer);
  });
  it('does not follow upstream redirects or leak transport errors', async () => {
    upstream.mockResolvedValueOnce(
      new Response(null, { status: 302, headers: { location: 'https://attacker.example' } })
    );
    expect((await proxyAdminRequest(request('orders'), ['orders'])).status).toBe(502);
    upstream.mockRejectedValueOnce(new Error(`secret ${token}`));
    const response = await proxyAdminRequest(request('orders'), ['orders']);
    expect(await response.text()).not.toContain(token);
  });
});
