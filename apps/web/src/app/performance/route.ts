import { parseMetric } from '../../lib/performance-metrics';

export const runtime = 'nodejs';
let windowStart = 0;
let requests = 0;
export async function POST(request: Request) {
  const response = (status: number) =>
    new Response(null, { status, headers: { 'Cache-Control': 'private, no-store' } });
  if (process.env.PERFORMANCE_METRICS_ENABLED !== 'true') return response(404);
  if (request.headers.get('origin') !== new URL(request.url).origin) return response(403);
  if (Date.now() - windowStart > 60000) {
    windowStart = Date.now();
    requests = 0;
  }
  if (++requests > 120) return response(429);
  if (!request.headers.get('content-type')?.startsWith('application/json') || !request.body)
    return response(400);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      length += chunk.value.length;
      if (length > 512) return response(413);
      chunks.push(chunk.value);
    }
    const data = parseMetric(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    if (!data) return response(400);
    console.info(JSON.stringify({ event: 'storefront.vital', ...data }));
    return response(204);
  } catch {
    return response(400);
  } finally {
    await reader.cancel().catch(() => {});
  }
}
