import { z } from 'zod';

export const OrderStatusSchema = z.enum([
  'pending',
  'awaiting_payment',
  'payment_failed',
  'confirmed',
  'preparing',
  'shipped',
  'delivered',
  'delivery_failed',
  'returned',
  'refund_requested',
  'refunded',
  'cancelled'
]);

export const PaymentMethodSchema = z.enum(['cash_on_delivery', 'online_card']);

export type OrderStatus = z.infer<typeof OrderStatusSchema>;
export type PaymentMethod = z.infer<typeof PaymentMethodSchema>;

export const AdminRoleSchema = z.enum(['owner', 'manager', 'fulfillment']);
export const ProductStatusSchema = z.enum(['draft', 'published', 'archived']);
export const PaymentStatusSchema = z.enum(['pending', 'paid', 'failed', 'refunded']);
export type AdminRole = z.infer<typeof AdminRoleSchema>;
export type ProductStatus = z.infer<typeof ProductStatusSchema>;
export type PaymentStatus = z.infer<typeof PaymentStatusSchema>;
/** Documented Boxly v1 creation fields. Credentials never belong in this shared contract. */
export interface BoxlyParcelOptions {
  destinataire_telephone2?: string;
  poids?: number;
  nb_pieces?: number;
  nature?: string;
  notes?: string;
  fragile?: boolean;
  ouvrable?: boolean;
}

export interface BoxlyCreationPayload extends BoxlyParcelOptions {
  destinataire_nom: string;
  destinataire_telephone: string;
  destinataire_adresse: string;
  destinataire_ville: string;
  destinataire_gouvernorat: string;
  cod: number;
  nb_pieces: number;
  fragile: boolean;
  ouvrable: boolean;
  /** Confirmation of a sale creates a delivery, never an exchange or return. */
  type: 'livraison';
}

export interface BoxlyTracking {
  reference: string;
  statut: string;
  tentatives_livraison?: number;
  date_livraison?: string | null;
  historique: Array<{ statut_apres: string; created_at: string }>;
}

/** Only documented, allowlisted fields; never pass through an arbitrary carrier response. */
export interface BoxlyParcelRecord extends Partial<Omit<BoxlyCreationPayload, 'cod' | 'type'>> {
  reference: string;
  statut?: string;
  cod?: string;
  type?: 'livraison' | 'echange' | 'retour';
  format?: 'pdf' | 'image';
  client_code?: string;
  client_nom?: string;
}
export interface BoxlyParcelList {
  data: BoxlyParcelRecord[];
  total: number;
  per_page: number;
  current_page: number;
  last_page: number;
}
