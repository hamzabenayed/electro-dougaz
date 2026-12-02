import type { NextRequest } from 'next/server';
import { proxyAdminRequest } from '../../../../lib/admin-proxy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handler(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return proxyAdminRequest(request, (await context.params).path);
}

export { handler as GET, handler as POST, handler as PUT, handler as PATCH, handler as DELETE };
