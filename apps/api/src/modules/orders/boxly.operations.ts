import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException
} from '@nestjs/common';
import type { BoxlyParcelList } from '@electro/contracts';
import { DatabaseService } from '../../database/database.service.js';
import { BoxlyClient, isRecord, isReference } from './boxly.client.js';
import { invalidBoxly, parcelResponse, trackingResponse } from './boxly.responses.js';
import type { BoxlyListDto } from './boxly.operations.dto.js';

interface Shipment {
  reference: string | null;
  state: string;
  cancellation_state: string | null;
}

@Injectable()
export class BoxlyOperations {
  constructor(
    private readonly db: DatabaseService,
    private readonly client: BoxlyClient
  ) {}

  private async shipment(id: string) {
    const { rows } = await this.db.query<Shipment>(
      'SELECT reference,state,cancellation_state FROM boxly_shipments WHERE order_id=$1',
      [id]
    );
    const shipment = rows[0];
    if (!shipment) throw new NotFoundException('Aucun envoi Boxly associé');
    if (!isReference(shipment.reference))
      throw new ConflictException(
        'Référence Boxly absente : rapprochement manuel requis, ne recréez pas le colis'
      );
    return { ...shipment, reference: shipment.reference };
  }

  async sync(id: string) {
    const shipment = await this.shipment(id);
    const tracking = trackingResponse(
      await this.client.post('suivi', { references: [shipment.reference] }),
      shipment.reference
    );
    await this.db.query(
      `UPDATE boxly_shipments SET tracking=$2,synced_at=now(),carrier_status=$3
      WHERE order_id=$1 AND reference=$4`,
      [id, JSON.stringify(tracking), tracking.statut, shipment.reference]
    );
    // A carrier status never implies stock restoration or a payment settlement.
    return tracking;
  }

  async list(filters: BoxlyListDto): Promise<BoxlyParcelList> {
    for (const value of [filters.date_debut, filters.date_fin]) {
      if (
        value &&
        (!Number.isFinite(Date.parse(value)) ||
          new Date(value).toISOString().slice(0, 10) !== value)
      )
        throw new BadRequestException('Date de filtre invalide');
    }
    if (filters.date_debut && filters.date_fin && filters.date_debut > filters.date_fin)
      throw new BadRequestException('Période invalide');
    const data = await this.client.post('liste', {
      ...(filters.statut === undefined ? {} : { statut: filters.statut }),
      ...(filters.date_debut === undefined ? {} : { date_debut: filters.date_debut }),
      ...(filters.date_fin === undefined ? {} : { date_fin: filters.date_fin }),
      ...(filters.search === undefined ? {} : { search: filters.search }),
      per_page: filters.per_page ?? 20
    });
    if (!isRecord(data) || !Array.isArray(data.data) || data.data.length > 200)
      return invalidBoxly();
    for (const key of ['total', 'per_page', 'current_page', 'last_page']) {
      if (!Number.isSafeInteger(data[key]) || (data[key] as number) < (key === 'total' ? 0 : 1))
        return invalidBoxly();
    }
    if (
      (data.per_page as number) > 200 ||
      (data.current_page as number) > (data.last_page as number)
    )
      return invalidBoxly();
    return {
      data: data.data.map(parcelResponse),
      total: data.total as number,
      per_page: data.per_page as number,
      current_page: data.current_page as number,
      last_page: data.last_page as number
    };
  }

  async label(id: string, format: 'pdf' | 'image' = 'pdf') {
    const shipment = await this.shipment(id);
    const data = parcelResponse(
      await this.client.post('bordereau', { reference: shipment.reference, format })
    );
    if (data.reference !== shipment.reference || data.format !== format) return invalidBoxly();
    // The supplied contract returns JSON data, not a PDF/image or a documented label URL.
    return data;
  }

  async cancel(id: string, actor: string, raison?: string) {
    const shipment = await this.shipment(id);
    if (shipment.cancellation_state === 'confirmed') return { cancelled: true };
    if (shipment.state !== 'created' || shipment.cancellation_state)
      throw new ConflictException('Envoi ou annulation à vérifier auprès de Boxly');
    const tracking = await this.sync(id);
    if (tracking.statut !== 'en_attente')
      throw new ConflictException('Boxly autorise uniquement l’annulation des colis en_attente');
    // Persist the intent BEFORE the external mutation. Concurrent clicks cannot cancel twice.
    const claimed = await this.db.transaction(async (tx) => {
      // Same lock order as OrdersService: avoid racing a local shipment/status transition.
      const order = await tx.query<{ status: string }>(
        'SELECT status FROM orders WHERE id=$1 FOR UPDATE',
        [id]
      );
      if (!order.rows[0] || !['confirmed', 'preparing'].includes(order.rows[0].status))
        throw new ConflictException(
          'Annulation Boxly autorisée uniquement avant expédition locale'
        );
      const result = await tx.query(
        `UPDATE boxly_shipments SET cancellation_state='requested',
        cancellation_actor_id=$2,cancellation_requested_at=now()
        WHERE order_id=$1 AND state='created' AND cancellation_state IS NULL RETURNING order_id`,
        [id, actor]
      );
      if (!result.rows.length) return false;
      await tx.query(
        `INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
        VALUES($1,'boxly.cancellation_requested','order',$2,'{}'::jsonb)`,
        [actor, id]
      );
      return true;
    });
    if (!claimed) throw new ConflictException('Une annulation est déjà en cours');
    try {
      const response = await this.client.post('annuler', {
        reference: shipment.reference,
        ...(raison ? { raison } : {})
      });
      if (
        !isRecord(response) ||
        response.reference !== shipment.reference ||
        response.message !== 'Colis annulé.'
      )
        return invalidBoxly();
    } catch (error) {
      await this.db.query(
        "UPDATE boxly_shipments SET cancellation_state='uncertain' WHERE order_id=$1 AND cancellation_state='requested'",
        [id]
      );
      throw error;
    }
    await this.db.transaction(async (tx) => {
      await tx.query(
        "UPDATE boxly_shipments SET cancellation_state='confirmed' WHERE order_id=$1 AND cancellation_state='requested'",
        [id]
      );
      await tx.query(
        `INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
        VALUES($1,'boxly.cancellation_confirmed','order',$2,'{}'::jsonb)`,
        [actor, id]
      );
    });
    return { cancelled: true };
  }
}
