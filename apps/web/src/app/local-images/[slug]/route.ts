import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const types: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jfif: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp'
};

const placeholder =
  '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240" viewBox="0 0 320 240"><rect width="320" height="240" rx="16" fill="#f5f7fb"/><g fill="none" stroke="#657084" stroke-width="4"><rect x="112" y="60" width="96" height="96" rx="12"/><circle cx="140" cy="88" r="10"/><path d="m114 140 30-30 22 22 16-18 24 28"/></g><text x="160" y="190" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#657084">Photo indisponible</text></svg>';
function imageResponse(request: Request, bytes: Uint8Array<ArrayBuffer>, type: string) {
  const etag = `"${createHash('sha256').update(bytes).digest('hex')}"`;
  const headers = {
    'Content-Type': type,
    'Cache-Control': 'public, no-cache, must-revalidate',
    ETag: etag,
    'X-Content-Type-Options': 'nosniff'
  };
  return new Response(request.headers.get('if-none-match') === etag ? null : bytes, {
    status: request.headers.get('if-none-match') === etag ? 304 : 200,
    headers
  });
}
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return new Response(null, { status: 404 });
  // pnpm runs Next from apps/web; the shared public directory is at the workspace root.
  const root = await realpath(path.resolve(process.cwd(), '../../public'));
  for (const [extension, contentType] of Object.entries(types)) {
    try {
      const file = await realpath(path.join(root, 'products', `${slug}.${extension}`));
      if (!file.startsWith(root + path.sep)) continue;
      return imageResponse(request, new Uint8Array(await readFile(file)), contentType);
    } catch {
      /* Try the next supported extension. */
    }
  }
  return imageResponse(request, new TextEncoder().encode(placeholder), 'image/svg+xml');
}
