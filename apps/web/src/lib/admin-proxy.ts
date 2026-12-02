import { type NextRequest, NextResponse } from 'next/server';

const cookieName =
  process.env.NODE_ENV === 'production' ? '__Host-electro-admin-session' : 'electro-admin-session';
const maximumBodyBytes = 8 * 1024 * 1024;
const noStore = { 'Cache-Control': 'no-store, private' };

class BodyTooLarge extends Error {}
async function boundedBody(request: NextRequest): Promise<ArrayBuffer | undefined> {
  if (!request.body) return undefined;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximumBodyBytes) {
        await reader.cancel();
        throw new BodyTooLarge();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes.buffer;
}

/** Same-origin BFF: the browser never receives the upstream bearer token. */
export async function proxyAdminRequest(request: NextRequest, segments: string[]) {
  const error = (message: string, status: number) =>
    NextResponse.json({ message }, { status, headers: noStore });
  if (!segments.length || segments.some((part) => !/^[a-zA-Z0-9_-]+$/.test(part)))
    return error('Chemin invalide.', 400);
  const mutation = !['GET', 'HEAD'].includes(request.method);
  // Next's internal URL may contain the container hostname. The trusted reverse
  // proxy must preserve Host and overwrite X-Forwarded-Proto (see nginx.conf).
  // Browsers cannot override Host; never use caller-supplied X-Forwarded-Host.
  const forwardedProtocol = request.headers.get('x-forwarded-proto');
  const protocol =
    forwardedProtocol === 'https' || forwardedProtocol === 'http'
      ? `${forwardedProtocol}:`
      : request.nextUrl.protocol;
  const expectedOrigin = `${protocol}//${request.headers.get('host') ?? request.nextUrl.host}`;
  // Custom header prevents cross-site form requests; Origin protects mutations.
  if (
    request.headers.get('X-Admin-Request') !== '1' ||
    (mutation && request.headers.get('origin') !== expectedOrigin)
  )
    return error('Origine de la requête refusée.', 403);

  const path = segments.join('/');
  const login = path === 'auth/login' && request.method === 'POST';
  const token = request.cookies.get(cookieName)?.value;
  if (!login && !token) return error('Session expirée. Reconnectez-vous.', 401);
  if (Number(request.headers.get('content-length')) > maximumBodyBytes)
    return error('Fichier trop volumineux.', 413);

  try {
    const body = mutation ? await boundedBody(request) : undefined;
    const headers = new Headers();
    const contentType = request.headers.get('content-type');
    if (contentType) headers.set('Content-Type', contentType);
    const idempotencyKey = request.headers.get('Idempotency-Key');
    if (idempotencyKey) headers.set('Idempotency-Key', idempotencyKey);
    if (token && !login) headers.set('Authorization', `Bearer ${token}`);
    const base = (
      process.env.API_INTERNAL_BASE_URL ??
      process.env.NEXT_PUBLIC_API_BASE_URL ??
      'http://localhost:4000/api/v1'
    ).replace(/\/$/, '');
    const upstream = await fetch(`${base}/admin/${path}${request.nextUrl.search}`, {
      method: request.method,
      headers,
      body: body?.byteLength ? body : undefined,
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(15000)
    });
    if (upstream.status >= 300 && upstream.status < 400)
      return error('Redirection API refusée.', 502);

    const cookieOptions = {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict' as const,
      path: '/'
    };
    if (login && upstream.ok) {
      const result = (await upstream.json()) as { token: string; expiresAt: string; user: unknown };
      const remaining = Math.floor((Date.parse(result.expiresAt) - Date.now()) / 1000);
      if (
        !/^[A-Za-z0-9_-]{43}$/.test(result.token) ||
        !Number.isFinite(remaining) ||
        remaining <= 0
      )
        return error('Réponse de connexion invalide.', 502);
      const input = JSON.parse(new TextDecoder().decode(body)) as { rememberMe?: boolean };
      const response = NextResponse.json(
        { user: result.user, expiresAt: result.expiresAt },
        { headers: noStore }
      );
      response.cookies.set(cookieName, result.token, {
        ...cookieOptions,
        ...(input.rememberMe === true ? { maxAge: Math.min(remaining, 30 * 86400) } : {})
      });
      return response;
    }
    const responseHeaders = new Headers(noStore);
    for (const name of ['content-type', 'content-disposition']) {
      const value = upstream.headers.get(name);
      if (value) responseHeaders.set(name, value);
    }
    const response = new NextResponse(upstream.body, {
      status: upstream.status,
      headers: responseHeaders
    });
    if (upstream.status === 401 || (path === 'auth/logout' && upstream.ok))
      response.cookies.set(cookieName, '', { ...cookieOptions, maxAge: 0 });
    return response;
  } catch (reason) {
    if (reason instanceof BodyTooLarge) return error('Fichier trop volumineux.', 413);
    // Never expose upstream credentials, URLs, or error bodies from transport failures.
    return error('Serveur indisponible. Veuillez réessayer.', 502);
  }
}
