import { BadGatewayException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
export const isReference = (value: unknown): value is string =>
  typeof value === 'string' && /^BX[0-9A-Za-z-]{1,77}$/.test(value);
export const isStatus = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value);

/** Fixed origin, no redirects, bounded responses, no retries or secret/raw error logging. */
@Injectable()
export class BoxlyClient {
  constructor(private readonly config: ConfigService) {}

  async post(
    endpoint: 'liste' | 'suivi' | 'annuler' | 'bordereau' | 'creer-lot',
    body: unknown
  ): Promise<unknown> {
    if (this.config.get('BOXLY_ENABLED') !== 'true' || !this.config.get<string>('BOXLY_API_KEY'))
      throw new ServiceUnavailableException('Boxly est désactivé ou non configuré');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
      const response = await fetch(`https://delivery.boxly.tn/api/v1/colis/${endpoint}`, {
        method: 'POST',
        redirect: 'error',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': this.config.getOrThrow<string>('BOXLY_API_KEY')
        },
        body: JSON.stringify(body)
      });
      if (!response.ok || !response.body) {
        await response.body?.cancel();
        throw new Error('Carrier response rejected');
      }
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 2_000_000) {
          await reader.cancel();
          throw new Error('Response too large');
        }
        chunks.push(value);
      }
      return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
    } catch {
      throw new BadGatewayException(
        'Boxly indisponible ou réponse invalide. Vérifiez le compte transporteur avant toute nouvelle action.'
      );
    } finally {
      clearTimeout(timeout);
    }
  }
}
