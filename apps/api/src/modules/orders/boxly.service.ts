import {
  BadRequestException,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../../database/database.service.js';

interface ShipmentOrder {
  id: string;
  customer_first_name: string;
  customer_last_name: string;
  phone: string;
  address: string;
  governorate: string;
  payment_method: string;
  total_millimes: number;
  subtotal_millimes: number;
}

export interface BoxlyPayload {
  destinataire_nom: string;
  destinataire_telephone: string;
  destinataire_adresse: string;
  destinataire_ville: string;
  destinataire_gouvernorat: string;
  cod: number;
  nb_pieces: number;
  fragile: boolean;
  ouvrable: boolean;
  type: 'livraison';
}

export function parcelPayload(order: ShipmentOrder, city: string, mode: string): BoxlyPayload {
  if (!['order_total', 'subtotal'].includes(mode))
    throw new BadRequestException('Convention COD Boxly non configurée');
  if (order.payment_method !== 'cash_on_delivery')
    throw new BadRequestException('Boxly : paiement à la livraison uniquement');
  if (city.trim().length < 2 || city.trim().length > 80)
    throw new BadRequestException('Ville de livraison requise pour Boxly');
  const amount = mode === 'order_total' ? order.total_millimes : order.subtotal_millimes;
  if (!Number.isSafeInteger(amount) || amount < 0)
    throw new BadRequestException('Montant COD invalide');
  return {
    destinataire_nom: `${order.customer_first_name} ${order.customer_last_name}`,
    destinataire_telephone: order.phone,
    destinataire_adresse: order.address,
    destinataire_ville: city.trim(),
    destinataire_gouvernorat: order.governorate,
    cod: amount / 1000,
    nb_pieces: 1,
    fragile: false,
    ouvrable: false,
    type: 'livraison'
  };
}

@Injectable()
export class BoxlyService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BoxlyService.name);
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  private stopped = false;
  private active?: AbortController;

  constructor(
    private readonly database: DatabaseService,
    private readonly config: ConfigService
  ) {}

  get enabled(): boolean {
    return this.config.get('BOXLY_ENABLED') === 'true';
  }
  get codMode(): string {
    return this.config.get<string>('BOXLY_COD_MODE', '');
  }

  async enqueue(
    client: PoolClient,
    order: ShipmentOrder,
    city: string,
    actorId: string
  ): Promise<void> {
    const payload = parcelPayload(order, city, this.codMode);
    await client.query(
      'INSERT INTO boxly_shipments(order_id,payload,actor_user_id) VALUES($1,$2,$3)',
      [order.id, JSON.stringify(payload), actorId]
    );
  }

  async detail(orderId: string) {
    const result = await this.database.query(
      `SELECT state,reference,carrier_status AS "carrierStatus",error_code AS "errorCode",
        payload->>'destinataire_ville' AS city,payload->>'cod' AS cod,updated_at AS "updatedAt"
       FROM boxly_shipments WHERE order_id=$1`,
      [orderId]
    );
    return { enabled: this.enabled, codMode: this.codMode, shipment: result.rows[0] ?? null };
  }

  onModuleInit() {
    if (!this.enabled) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, 15_000);
    this.timer.unref();
    void this.tick();
  }

  onModuleDestroy() {
    this.stopped = true;
    clearInterval(this.timer);
    this.active?.abort();
  }

  async tick(): Promise<void> {
    if (!this.enabled || this.running || this.stopped) return;
    this.running = true;
    try {
      // A killed process may have sent its POST. Never reclaim it for another attempt.
      await this.database
        .query(`UPDATE boxly_shipments SET state='uncertain',error_code='interrupted',updated_at=now()
        WHERE state='submitting' AND updated_at < now() - interval '5 minutes'`);
      const result = await this.database.query<{ order_id: string; payload: BoxlyPayload }>(
        `UPDATE boxly_shipments SET state='submitting',updated_at=now()
         WHERE order_id=(SELECT order_id FROM boxly_shipments WHERE state='queued'
           ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1)
         RETURNING order_id,payload`
      );
      const job = result.rows[0];
      if (!job) return;
      await this.send(job.order_id, job.payload);
    } catch {
      // Never log API keys, payloads, carrier responses or customer information.
      this.logger.error(
        'Boxly worker could not complete a database operation; reconciliation may be required'
      );
    } finally {
      this.running = false;
    }
  }

  private async send(orderId: string, payload: BoxlyPayload): Promise<void> {
    const controller = new AbortController();
    this.active = controller;
    const timeout = setTimeout(() => controller.abort(), 15_000);
    let reference: string | undefined;
    let carrierStatus: string | undefined;
    let verified = false;
    let errorCode = 'network_or_timeout';
    try {
      const response = await fetch('https://delivery.boxly.tn/api/v1/colis/creer', {
        method: 'POST',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': this.config.getOrThrow<string>('BOXLY_API_KEY')
        },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      if (!response.ok) {
        errorCode = `http_${response.status}`;
        await response.body?.cancel();
      } else {
        errorCode = 'invalid_response';
        const data: unknown = await response.json();
        if (
          data &&
          typeof data === 'object' &&
          'reference' in data &&
          typeof data.reference === 'string' &&
          /^BX[0-9A-Za-z-]{1,77}$/.test(data.reference) &&
          'statut' in data &&
          typeof data.statut === 'string' &&
          data.statut.length > 0 &&
          data.statut.length <= 80
        ) {
          reference = data.reference;
          carrierStatus = data.statut;
          const cod = 'cod' in data ? String(data.cod) : '';
          const [whole, fraction = ''] = cod.split('.');
          const returnedMillimes = Number(whole) * 1000 + Number(fraction.padEnd(3, '0'));
          verified =
            /^\d+(\.\d{1,3})?$/.test(cod) &&
            Number.isSafeInteger(returnedMillimes) &&
            returnedMillimes === Math.round(payload.cod * 1000);
          if (!verified) errorCode = 'cod_mismatch';
        }
      }
    } catch {
      // Even an HTTP error can be ambiguous without the carrier's idempotency contract.
    } finally {
      clearTimeout(timeout);
      this.active = undefined;
    }
    await this.database.query(
      `UPDATE boxly_shipments SET state=$2,reference=$3,carrier_status=$4,error_code=$5,updated_at=now()
       WHERE order_id=$1 AND state IN ('submitting','uncertain')`,
      [
        orderId,
        verified ? 'created' : 'uncertain',
        reference ?? null,
        carrierStatus ?? null,
        verified ? null : errorCode
      ]
    );
  }
}
