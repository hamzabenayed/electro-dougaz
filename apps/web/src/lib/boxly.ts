import type { BoxlyCreationPayload, BoxlyParcelOptions } from '@electro/contracts';
import type { ApiOrder } from './orders';

export interface BoxlyDraft {
  phone2: string;
  weight: string;
  pieces: string;
  nature: string;
  notes: string;
  fragile: boolean;
  openable: boolean;
}

export function initialBoxlyDraft(order?: ApiOrder): BoxlyDraft {
  return {
    phone2: '',
    weight: '',
    pieces: '1',
    nature: order?.items?.map((item) => `${item.productName} × ${item.quantity}`).join('; ') ?? '',
    notes: order ? `Commande ${order.reference}` : '',
    fragile: false,
    openable: false
  };
}

const phone = (value: string) =>
  value.replace(/\s/g, '').replace(/^(?:\+216|00216|216)(?=\d{8}$)/, '');
const weight = (value: string) => value.trim().replace(',', '.');

export function boxlyDraftErrors(draft: BoxlyDraft): string[] {
  const errors: string[] = [];
  if (draft.phone2.trim() && !/^\d{8}$/.test(phone(draft.phone2)))
    errors.push('Le deuxième téléphone doit contenir 8 chiffres tunisiens.');
  if (!/^\d+$/.test(draft.pieces) || Number(draft.pieces) < 1 || Number(draft.pieces) > 100)
    errors.push('Le nombre de pièces doit être un entier entre 1 et 100.');
  if (
    draft.weight.trim() &&
    (!/^\d+(\.\d{1,3})?$/.test(weight(draft.weight)) ||
      Number(weight(draft.weight)) < 0.001 ||
      Number(weight(draft.weight)) > 1000)
  )
    errors.push('Poids : de 0,001 à 1000, avec trois décimales maximum (unité Boxly).');
  if (draft.nature.trim().length > 1000)
    errors.push(
      'La nature du colis dépasse 1000 caractères : résumez le contenu avant confirmation.'
    );
  if (draft.notes.trim().length > 2000) errors.push('Les notes dépassent 2000 caractères.');
  return errors;
}

export function boxlyOptions(draft: BoxlyDraft): BoxlyParcelOptions {
  if (boxlyDraftErrors(draft).length) throw new Error('Vérifiez les détails du colis Boxly.');
  return {
    ...(draft.phone2.trim() ? { destinataire_telephone2: phone(draft.phone2) } : {}),
    ...(draft.weight.trim() ? { poids: Number(weight(draft.weight)) } : {}),
    ...(draft.nature.trim() ? { nature: draft.nature.trim() } : {}),
    ...(draft.notes.trim() ? { notes: draft.notes.trim() } : {}),
    nb_pieces: Number(draft.pieces),
    fragile: draft.fragile,
    ouvrable: draft.openable
  };
}

export function boxlyPreview(
  order: ApiOrder,
  city: string,
  draft: BoxlyDraft
): BoxlyCreationPayload {
  return {
    ...boxlyOptions(draft),
    destinataire_nom: `${order.customer.firstName.trim()} ${order.customer.lastName.trim()}`,
    destinataire_telephone: phone(order.customer.phone),
    destinataire_adresse: order.customer.address.trim(),
    destinataire_ville: city.trim(),
    destinataire_gouvernorat: order.customer.governorate.trim(),
    cod:
      (order.boxly?.codMode === 'subtotal' ? order.subtotalMillimes : order.totalMillimes) / 1000,
    nb_pieces: Number(draft.pieces),
    fragile: draft.fragile,
    ouvrable: draft.openable,
    type: 'livraison'
  };
}

export const boxlyFields: Array<[keyof BoxlyCreationPayload, string]> = [
  ['destinataire_nom', 'Destinataire'],
  ['destinataire_telephone', 'Téléphone principal'],
  ['destinataire_telephone2', 'Deuxième téléphone'],
  ['destinataire_adresse', 'Adresse complète'],
  ['destinataire_ville', 'Ville / localité'],
  ['destinataire_gouvernorat', 'Gouvernorat'],
  ['cod', 'Montant COD (DT)'],
  ['poids', 'Poids (unité Boxly)'],
  ['nb_pieces', 'Nombre de pièces'],
  ['nature', 'Nature / contenu'],
  ['notes', 'Notes'],
  ['fragile', 'Fragile'],
  ['ouvrable', 'Ouverture autorisée'],
  ['type', 'Type d’envoi']
];
