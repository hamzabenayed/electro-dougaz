import { randomUUID } from 'node:crypto';
import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { BoxlyTracking } from '@electro/contracts';
import { DatabaseService } from '../../database/database.service.js';
import { BoxlyClient } from './boxly.client.js';
import { invalidBoxly, trackingResponse } from './boxly.responses.js';

interface TrackingRow {
  reference: string | null;
  state: string;
  cancellation_state: string | null;
  tracking_claim: string | null;
  carrier_event_at: Date | null;
  tracking: BoxlyTracking | null;
}

/** Only status codes evidenced by the supplied Boxly v1 documentation are mapped. */
export function boxlyOrderStatus(current: string, carrier: string): string | undefined {
  if (!['confirmed', 'preparing', 'shipped', 'delivery_failed'].includes(current)) return;
  if (carrier === 'livre') return 'delivered';
  if (carrier === 'enleve' && ['confirmed', 'preparing'].includes(current)) return 'shipped';
  // en_attente/unknown codes never roll an order back. Failures/returns need review.
}

/** A matching, unambiguous latest carrier event is required for an automatic transition. */
export function boxlyEventAt(tracking: BoxlyTracking): number | undefined {
  if (!tracking.historique.length) return;
  const latest = Math.max(...tracking.historique.map((event) => Date.parse(event.created_at)));
  if (
    latest > Date.now() + 300_000 ||
    tracking.historique.some(
      (event) => Date.parse(event.created_at) === latest && event.statut_apres !== tracking.statut
    )
  )
    return invalidBoxly();
  return latest;
}

@Injectable()
export class BoxlyTrackingService {
  private readonly logger = new Logger(BoxlyTrackingService.name);
  private timer?: ReturnType<typeof setInterval>;
  private running?: Promise<void>;
  private stopped = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly client: BoxlyClient,
    private readonly config: ConfigService
  ) {}

  get enabled(): boolean {
    return (
      this.config.get('BOXLY_ENABLED') === 'true' &&
      this.config.get('BOXLY_TRACKING_ENABLED', 'true') === 'true'
    );
  }

  private get interval(): number {
    return Number(this.config.get('BOXLY_TRACKING_INTERVAL_SECONDS', 300));
  }

  onModuleInit() {
    if (!this.enabled) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, 30_000);
    this.timer.unref();
    void this.tick();
  }

  async onModuleDestroy() {
    this.stopped = true;
    clearInterval(this.timer);
    await this.running;
  }

  async tick(): Promise<void> {
    if (!this.enabled || this.stopped || this.running) return;
    this.running = this.poll();
    try {
      await this.running;
    } finally {
      this.running = undefined;
    }
  }

  private async poll(): Promise<void> {
    const claim = randomUUID();
    try {
      // Claim outside the HTTP calls: no open DB transactions during carrier requests.
      // Five-minute leases cover ten sequential 15-second calls and survive process death.
      const { rows } = await this.db.query<{ order_id: string; reference: string }>(
        `WITH due AS (
          SELECT s.order_id FROM boxly_shipments s JOIN orders o ON o.id=s.order_id
          WHERE s.state='created' AND s.reference IS NOT NULL
            AND s.cancellation_state IS NULL AND s.tracking_next_at <= now()
            AND (o.status IN ('confirmed','preparing','shipped','delivery_failed') OR
              (o.status IN ('delivered','returned') AND COALESCE(
                (SELECT max(h.created_at) FROM order_status_history h
                 WHERE h.order_id=o.id AND h.to_status IN ('delivered','returned')),
                o.updated_at) > now()-interval '30 days'))
          ORDER BY s.tracking_next_at,s.order_id FOR UPDATE OF s SKIP LOCKED LIMIT 10
        ) UPDATE boxly_shipments s SET tracking_claim=$1,tracking_next_at=now()+interval '5 minutes'
          FROM due WHERE s.order_id=due.order_id RETURNING s.order_id,s.reference`,
        [claim]
      );
      for (const job of rows) {
        if (this.stopped) break;
        try {
          const tracking = trackingResponse(
            await this.client.post('suivi', { references: [job.reference] }),
            job.reference
          );
          if (this.stopped) break;
          await this.apply(job.order_id, tracking, claim);
        } catch {
          // Read-only tracking is safe to retry. Never log raw errors, keys or customer data.
          await this.db.query(
            `UPDATE boxly_shipments SET tracking_claim=NULL,
              tracking_failures=LEAST(tracking_failures+1,10),
              tracking_error_code='unavailable_or_invalid',
              tracking_next_at=now()+make_interval(secs => LEAST(3600,$3*power(2,LEAST(tracking_failures,4)))::int)
             WHERE order_id=$1 AND tracking_claim=$2`,
            [job.order_id, claim, this.interval]
          );
          this.logger.warn('Boxly tracking check failed; a bounded retry has been scheduled');
        }
      }
    } catch {
      this.logger.error('Boxly tracking worker failed; outstanding leases expire automatically');
    } finally {
      // Release unprocessed leases on graceful shutdown; crashed processes recover at expiry.
      if (this.stopped) {
        try {
          await this.db.query(
            'UPDATE boxly_shipments SET tracking_claim=NULL,tracking_next_at=now() WHERE tracking_claim=$1',
            [claim]
          );
        } catch {
          /* Lease expiry is the fallback. */
        }
      }
    }
  }

  /** Shared by manual tracking and polling, including stale-response and concurrency guards. */
  async apply(id: string, tracking: BoxlyTracking, claim?: string): Promise<BoxlyTracking> {
    const eventAt = boxlyEventAt(tracking);
    return this.db.transaction(async (tx) => {
      // All order-changing paths lock order first, then shipment (also cancellation/confirmation).
      const order = (
        await tx.query<{ status: string }>('SELECT status FROM orders WHERE id=$1 FOR UPDATE', [id])
      ).rows[0];
      if (!order) throw new NotFoundException('Commande introuvable');
      const row = (
        await tx.query<TrackingRow>(
          `SELECT reference,state,cancellation_state,tracking_claim,carrier_event_at,tracking
         FROM boxly_shipments WHERE order_id=$1 FOR UPDATE`,
          [id]
        )
      ).rows[0];
      if (!row || row.reference !== tracking.reference)
        throw new ConflictException('Référence Boxly modifiée : synchronisez à nouveau');
      if (claim && row.tracking_claim !== claim) return row.tracking ?? tracking;

      // Preserve observations, including events omitted from a later snapshot and stale
      // responses. Never overwrite an event: contradictory observations remain visible.
      const events = [...(row.tracking?.historique ?? []), ...tracking.historique];
      if (events.length) {
        await tx.query(
          `INSERT INTO boxly_tracking_events(order_id,reference,status,occurred_at)
           SELECT $1,$2,event->>'statut_apres',(event->>'created_at')::timestamptz
           FROM jsonb_array_elements($3::jsonb) event
           ON CONFLICT(order_id,reference,status,occurred_at) DO NOTHING`,
          [id, tracking.reference, JSON.stringify(events)]
        );
      }
      const pollInterval =
        ['delivered', 'returned'].includes(order.status) || tracking.statut === 'livre'
          ? 86400
          : this.interval;

      // Legacy snapshots also provide a watermark before their first automated check.
      const previousAt =
        row.carrier_event_at?.getTime() ??
        (row.tracking?.historique.length
          ? Math.max(...row.tracking.historique.map((event) => Date.parse(event.created_at)))
          : undefined);
      const stale =
        previousAt !== undefined &&
        (eventAt === undefined ||
          eventAt < previousAt ||
          (eventAt === previousAt && row.tracking?.statut !== tracking.statut));
      if (stale) {
        await tx.query(
          `UPDATE boxly_shipments SET tracking_claim=NULL,tracking_error_code='stale_response',
           tracking_next_at=now()+make_interval(secs => $2) WHERE order_id=$1`,
          [id, pollInterval]
        );
        return row.tracking ?? tracking;
      }
      await tx.query(
        `UPDATE boxly_shipments SET tracking=$2,carrier_status=$3,synced_at=now(),
          carrier_event_at=$4,tracking_claim=NULL,tracking_failures=0,tracking_error_code=NULL,
          tracking_next_at=now()+make_interval(secs => $5) WHERE order_id=$1`,
        [
          id,
          JSON.stringify(tracking),
          tracking.statut,
          eventAt === undefined ? null : new Date(eventAt),
          pollInterval
        ]
      );
      const next =
        this.enabled && row.state === 'created' && !row.cancellation_state && eventAt !== undefined
          ? boxlyOrderStatus(order.status, tracking.statut)
          : undefined;
      if (next && next !== order.status) {
        await tx.query('UPDATE orders SET status=$2,updated_at=now() WHERE id=$1', [id, next]);
        await tx.query(
          `INSERT INTO order_status_history(order_id,from_status,to_status,created_at,source)
           VALUES($1,$2,$3,$4,'boxly')`,
          [id, order.status, next, new Date(eventAt!)]
        );
        await tx.query(
          `INSERT INTO audit_logs(action,entity_type,entity_id,metadata)
           VALUES('order.status_synced_from_boxly','order',$1,$2)`,
          [
            id,
            JSON.stringify({
              source: 'boxly',
              from: order.status,
              to: next,
              reference: tracking.reference,
              carrierStatus: tracking.statut,
              carrierEventAt: new Date(eventAt!).toISOString()
            })
          ]
        );
      }
      // Deliberately no payment ledger, payment_status, refund, stock or parcel-creation writes.
      return tracking;
    });
  }
}
