import {
  BadRequestException,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import type { BoxlyCreationPayload, BoxlyParcelOptions } from '@electro/contracts';
import { BoxlyParcelOptionsDto } from './boxly.dto.js';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../../database/database.service.js';
import { BoxlyClient, isRecord, isReference } from './boxly.client.js';
import { normalizePhone } from './phone.js';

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

export type BoxlyPayload = BoxlyCreationPayload;

export function parcelPayload(
  order: ShipmentOrder,
  city: string,
  mode: string,
  input: BoxlyParcelOptions = {}
): BoxlyPayload {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new BadRequestException('Options Boxly invalides');
  const options = plainToInstance(BoxlyParcelOptionsDto, input);
  if (
    validateSync(options, {
      whitelist: true,
      forbidNonWhitelisted: true,
      forbidUnknownValues: true
    }).length
  )
    throw new BadRequestException(
      'Détails du colis Boxly invalides. Vérifiez le téléphone, le poids, les pièces et les textes.'
    );
  if (!['order_total', 'subtotal'].includes(mode))
    throw new BadRequestException('Convention COD Boxly non configurée');
  if (order.payment_method !== 'cash_on_delivery')
    throw new BadRequestException('Boxly : paiement à la livraison uniquement');
  const firstName = order.customer_first_name?.trim();
  const lastName = order.customer_last_name?.trim();
  const address = order.address?.trim();
  const governorate = order.governorate?.trim();
  const phone = typeof order.phone === 'string' ? normalizePhone(order.phone) : '';
  if (!firstName || !lastName || !address || !governorate || !/^\d{8}$/.test(phone))
    throw new BadRequestException(
      'Coordonnées client incomplètes : vérifiez nom, téléphone, adresse et gouvernorat avant confirmation.'
    );
  if (city.trim().length < 2 || city.trim().length > 80)
    throw new BadRequestException('Ville de livraison requise pour Boxly');
  const amount = mode === 'order_total' ? order.total_millimes : order.subtotal_millimes;
  if (!Number.isSafeInteger(amount) || amount < 0)
    throw new BadRequestException('Montant COD invalide');
  return {
    destinataire_nom: `${firstName} ${lastName}`,
    destinataire_telephone: phone,
    destinataire_adresse: address,
    destinataire_ville: city.trim(),
    destinataire_gouvernorat: governorate,
    cod: amount / 1000,
    ...(options.destinataire_telephone2 === undefined
      ? {}
      : { destinataire_telephone2: options.destinataire_telephone2 }),
    ...(options.poids === undefined ? {} : { poids: options.poids }),
    ...(options.nature === undefined ? {} : { nature: options.nature }),
    ...(options.notes === undefined ? {} : { notes: options.notes }),
    nb_pieces: options.nb_pieces ?? 1,
    fragile: options.fragile ?? false,
    ouvrable: options.ouvrable ?? false,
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
    private readonly config: ConfigService,
    private readonly client: BoxlyClient = new BoxlyClient(config)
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
    actorId: string,
    options?: BoxlyParcelOptions
  ): Promise<void> {
    const payload = parcelPayload(order, city, this.codMode, options);
    await client.query(
      'INSERT INTO boxly_shipments(order_id,payload,actor_user_id) VALUES($1,$2,$3)',
      [order.id, JSON.stringify(payload), actorId]
    );
  }

  async detail(orderId: string) {
    const result = await this.database.query(
      `SELECT state,reference,carrier_status AS "carrierStatus",error_code AS "errorCode",
        payload->>'destinataire_ville' AS city,payload->>'cod' AS cod,updated_at AS "updatedAt",created_at AS "queuedAt",
        payload AS "submittedPayload", tracking, synced_at AS "syncedAt",
        cancellation_state AS "cancellationState",tracking_error_code AS "trackingErrorCode"
       FROM boxly_shipments WHERE order_id=$1`,
      [orderId]
    );
    const events = result.rows.length
      ? await this.database.query(
          `SELECT id,reference,status,occurred_at AS "occurredAt",observed_at AS "observedAt"
       FROM boxly_tracking_events WHERE order_id=$1 ORDER BY occurred_at DESC,id DESC LIMIT 1001`,
          [orderId]
        )
      : { rows: [] };
    return {
      enabled: this.enabled,
      codMode: this.codMode,
      autoTrackingEnabled:
        this.enabled && this.config.get('BOXLY_TRACKING_ENABLED', 'true') === 'true',
      shipment: result.rows[0]
        ? {
            ...result.rows[0],
            eventHistory: events.rows.slice(0, 1000),
            eventHistoryTruncated: events.rows.length > 1000
          }
        : null
    };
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
         WHERE order_id IN (SELECT order_id FROM boxly_shipments WHERE state='queued'
           ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 100)
         RETURNING order_id,payload`
      );
      if (!result.rows.length) return;
      if (result.rows.length === 1) {
        const job = result.rows[0]!;
        await this.send(job.order_id, job.payload);
      } else await this.sendBatch(result.rows);
    } catch {
      // Never log API keys, payloads, carrier responses or customer information.
      this.logger.error(
        'Boxly worker could not complete a database operation; reconciliation may be required'
      );
    } finally {
      this.running = false;
    }
  }

  private async sendBatch(jobs: Array<{ order_id: string; payload: BoxlyPayload }>): Promise<void> {
    let results: Array<Record<string, unknown>> | undefined;
    try {
      const response = await this.client.post('creer-lot', {
        colis: jobs.map((job) => job.payload)
      });
      if (
        isRecord(response) &&
        response.total === jobs.length &&
        Array.isArray(response.results) &&
        response.results.length === jobs.length
      ) {
        const candidates = response.results as unknown[];
        const indices = new Set<number>();
        const references = new Set<string>();
        const valid = candidates.every((item) => {
          if (
            !isRecord(item) ||
            !Number.isInteger(item.index) ||
            (item.index as number) < 0 ||
            (item.index as number) >= jobs.length ||
            indices.has(item.index as number) ||
            !['cree', 'erreur'].includes(String(item.statut))
          )
            return false;
          indices.add(item.index as number);
          if (item.statut === 'cree') {
            if (!isReference(item.reference) || references.has(item.reference)) return false;
            references.add(item.reference);
          }
          return true;
        });
        if (
          valid &&
          response.created === references.size &&
          response.errors === jobs.length - references.size
        )
          results = candidates as Array<Record<string, unknown>>;
      }
    } catch {
      /* An ambiguous batch must never be resent automatically. */
    }
    for (let index = 0; index < jobs.length; index++) {
      const job = jobs[index]!;
      const item = results?.find((entry) => entry.index === index);
      const reference =
        item?.statut === 'cree' && isReference(item.reference) ? item.reference : null;
      const cod =
        typeof item?.cod === 'string' || typeof item?.cod === 'number' ? String(item.cod) : '';
      const [whole, fraction = ''] = cod.split('.');
      const millimes = Number(whole) * 1000 + Number(fraction.padEnd(3, '0'));
      const verified =
        !!reference &&
        /^\d+(\.\d{1,3})?$/.test(cod) &&
        Number.isSafeInteger(millimes) &&
        millimes === Math.round(job.payload.cod * 1000);
      // 'cree' is the batch result, NOT a carrier delivery status. Fetch suivi for that.
      await this.database.query(
        `UPDATE boxly_shipments SET state=$2,reference=$3,error_code=$4,updated_at=now()
        WHERE order_id=$1 AND state='submitting'`,
        [
          job.order_id,
          verified ? 'created' : 'uncertain',
          reference,
          verified
            ? null
            : reference
              ? 'cod_mismatch'
              : item?.statut === 'erreur'
                ? 'batch_validation'
                : 'batch_uncertain'
        ]
      );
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
