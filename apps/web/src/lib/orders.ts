import type { BoxlyCreationPayload, BoxlyTracking } from '@electro/contracts';

export interface ApiOrder {
  boxly?: {
    enabled: boolean;
    codMode: string;
    autoTrackingEnabled?: boolean;
    shipment: null | {
      state: 'queued' | 'submitting' | 'created' | 'uncertain';
      reference: string | null;
      carrierStatus: string | null;
      errorCode: string | null;
      city: string;
      cod: string;
      updatedAt: string;
      queuedAt?: string;
      submittedPayload?: BoxlyCreationPayload;
      tracking?: BoxlyTracking | null;
      syncedAt?: string | null;
      trackingErrorCode?: string | null;
      eventHistory?: Array<{
        id: string;
        reference: string;
        status: string;
        occurredAt: string;
        observedAt: string;
      }>;
      eventHistoryTruncated?: boolean;
      cancellationState?: 'requested' | 'confirmed' | 'uncertain' | null;
    };
  };
  history?: Array<{
    status: string;
    at: string;
    source?: 'admin' | 'system' | 'boxly';
    actor?: string | null;
  }>;
  carrierManaged?: boolean;
  id: string;
  reference: string;
  status: string;
  paymentStatus: string;
  paymentMethod: string;
  customer: {
    firstName: string;
    lastName: string;
    phone: string;
    address: string;
    governorate: string;
  };
  subtotalMillimes: number;
  deliveryMillimes: number;
  totalMillimes: number;
  createdAt: string;
  items?: Array<{
    id: string;
    productName: string;
    sku?: string;
    quantity: number;
    unitPriceMillimes: number;
    lineTotalMillimes: number;
  }>;
}
export const orderLabels: Record<string, string> = {
  pending: 'À confirmer',
  confirmed: 'Confirmée',
  preparing: 'En préparation',
  shipped: 'Expédiée',
  delivered: 'Livrée',
  delivery_failed: 'Livraison échouée',
  returned: 'Retournée',
  cancelled: 'Annulée',
  awaiting_payment: 'En attente de paiement',
  payment_failed: 'Paiement échoué'
};
export const orderTransitions: Record<string, string[]> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['preparing', 'cancelled'],
  preparing: ['shipped', 'cancelled'],
  shipped: ['delivered', 'delivery_failed'],
  delivery_failed: ['shipped', 'returned'],
  delivered: ['returned'],
  returned: [],
  cancelled: []
};
