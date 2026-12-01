// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { POST } from './route';
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
const metric = { route: 'product', name: 'LCP', value: 900, device: 'mobile' };
function request(data: unknown, origin = 'https://shop.example') {
  return new Request('https://shop.example/performance', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
}
it('is opt-in and rejects foreign origins, identifiers and oversized bodies', async () => {
  const log = vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.stubEnv('PERFORMANCE_METRICS_ENABLED', 'false');
  expect((await POST(request(metric))).status).toBe(404);
  vi.stubEnv('PERFORMANCE_METRICS_ENABLED', 'true');
  expect((await POST(request(metric, 'https://other.example'))).status).toBe(403);
  expect((await POST(request({ ...metric, phone: '22334455' }))).status).toBe(400);
  expect((await POST(request({ name: 'x'.repeat(600) }))).status).toBe(413);
  expect(log).not.toHaveBeenCalled();
  expect((await POST(request(metric))).status).toBe(204);
  expect(log).toHaveBeenCalledWith(JSON.stringify({ event: 'storefront.vital', ...metric }));
});
