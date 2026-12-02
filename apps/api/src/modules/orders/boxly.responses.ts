import { BadGatewayException } from '@nestjs/common';
import type { BoxlyParcelRecord, BoxlyTracking } from '@electro/contracts';
import { isRecord, isReference, isStatus } from './boxly.client.js';

export function invalidBoxly(): never {
  throw new BadGatewayException('Réponse Boxly incomplète ou incohérente');
}
function date(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 64 &&
    /^\d{4}-\d{2}-\d{2}T/.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}
export function trackingResponse(value: unknown, reference: string): BoxlyTracking {
  if (!Array.isArray(value) || value.length !== 1) return invalidBoxly();
  const item: unknown = value[0];
  if (
    !isRecord(item) ||
    item.reference !== reference ||
    !isStatus(item.statut) ||
    !Array.isArray(item.historique) ||
    item.historique.length > 1000
  )
    return invalidBoxly();
  const historique = item.historique.map((event: unknown) => {
    if (!isRecord(event) || !isStatus(event.statut_apres) || !date(event.created_at))
      return invalidBoxly();
    return { statut_apres: event.statut_apres, created_at: event.created_at };
  });
  const result: BoxlyTracking = { reference, statut: item.statut, historique };
  if (item.tentatives_livraison !== undefined) {
    if (
      !Number.isSafeInteger(item.tentatives_livraison) ||
      (item.tentatives_livraison as number) < 0
    )
      return invalidBoxly();
    result.tentatives_livraison = item.tentatives_livraison as number;
  }
  if (item.date_livraison !== undefined) {
    if (item.date_livraison !== null && !date(item.date_livraison)) return invalidBoxly();
    result.date_livraison = item.date_livraison;
  }
  return result;
}

type ParcelField = keyof BoxlyParcelRecord | 'response';
type ParcelExpectation =
  | 'object'
  | 'BX_reference'
  | 'string_max_4000'
  | 'status_code'
  | 'nonnegative_decimal_max_3_places'
  | 'positive_number'
  | 'positive_safe_integer'
  | 'boolean'
  | 'livraison_or_echange_or_retour'
  | 'pdf_or_image'
  | 'matching_order_reference'
  | 'matching_requested_format';
type InvalidParcel = (field: ParcelField, expected: ParcelExpectation, value: unknown) => never;

// Only code-owned field/rule names and coarse types may enter an error response.
// Never serialize carrier values, object keys, reference IDs or nested errors.
const invalidBordereau: InvalidParcel = (field, expected, value) => {
  const received =
    value === undefined
      ? 'missing'
      : value === null
        ? 'null'
        : Array.isArray(value)
          ? 'array'
          : typeof value;
  throw new BadGatewayException({
    statusCode: 502,
    error: 'Bad Gateway',
    code: 'BOXLY_BORDEREAU_INVALID',
    message: `Réponse Boxly incomplète ou incohérente (bordereau : ${field}; attendu : ${expected}; reçu : ${received}).`,
    diagnostic: { endpoint: 'bordereau', field, expected, received }
  });
};

export function bordereauResponse(
  value: unknown,
  reference: string,
  format: 'pdf' | 'image'
): BoxlyParcelRecord {
  const data = parseParcel(value, invalidBordereau, { decimalWeightStrings: true });
  if (data.reference !== reference)
    return invalidBordereau('reference', 'matching_order_reference', data.reference);
  if (data.format !== format)
    return invalidBordereau('format', 'matching_requested_format', data.format);
  return data;
}

export function parcelResponse(value: unknown): BoxlyParcelRecord {
  return parseParcel(value, () => invalidBoxly());
}

function parseParcel(
  value: unknown,
  invalid: InvalidParcel,
  options: { decimalWeightStrings?: boolean } = {}
): BoxlyParcelRecord {
  if (!isRecord(value)) return invalid('response', 'object', value);
  if (!isReference(value.reference)) return invalid('reference', 'BX_reference', value.reference);
  const result: BoxlyParcelRecord = { reference: value.reference };
  const strings = [
    'destinataire_nom',
    'destinataire_telephone',
    'destinataire_telephone2',
    'destinataire_adresse',
    'destinataire_ville',
    'destinataire_gouvernorat',
    'nature',
    'notes',
    'client_code',
    'client_nom'
  ] as const;
  for (const key of strings) {
    if (value[key] === undefined || value[key] === null) continue;
    if (typeof value[key] !== 'string' || value[key].length > 4000)
      return invalid(key, 'string_max_4000', value[key]);
    result[key] = value[key];
  }
  if (value.statut !== undefined) {
    if (!isStatus(value.statut)) return invalid('statut', 'status_code', value.statut);
    result.statut = value.statut;
  }
  if (value.cod !== undefined) {
    if (
      (typeof value.cod !== 'string' && typeof value.cod !== 'number') ||
      !/^\d+(\.\d{1,3})?$/.test(String(value.cod)) ||
      !Number.isFinite(Number(value.cod))
    )
      return invalid('cod', 'nonnegative_decimal_max_3_places', value.cod);
    result.cod = String(value.cod);
  }
  for (const key of ['poids', 'nb_pieces'] as const) {
    if (value[key] === undefined || value[key] === null) continue;
    const raw = value[key];
    // Normalize only Boxly's decimal-string bordereau weight after checking full syntax.
    // Broad Number()/parseFloat() coercion would also accept unsafe or malformed inputs.
    const numeric =
      key === 'poids' &&
      options.decimalWeightStrings &&
      typeof raw === 'string' &&
      raw.length <= 64 &&
      /^\d+(?:\.\d+)?$/.test(raw)
        ? Number(raw)
        : raw;
    if (
      typeof numeric !== 'number' ||
      !Number.isFinite(numeric) ||
      numeric <= 0 ||
      (key === 'nb_pieces' && !Number.isSafeInteger(numeric))
    )
      return invalid(
        key,
        key === 'nb_pieces' ? 'positive_safe_integer' : 'positive_number',
        value[key]
      );
    result[key] = numeric;
  }
  for (const key of ['fragile', 'ouvrable'] as const) {
    if (value[key] === undefined || value[key] === null) continue;
    if (typeof value[key] !== 'boolean') return invalid(key, 'boolean', value[key]);
    result[key] = value[key];
  }
  if (value.type !== undefined) {
    if (typeof value.type !== 'string' || !['livraison', 'echange', 'retour'].includes(value.type))
      return invalid('type', 'livraison_or_echange_or_retour', value.type);
    result.type = value.type as BoxlyParcelRecord['type'];
  }
  if (value.format !== undefined) {
    if (value.format !== 'pdf' && value.format !== 'image')
      return invalid('format', 'pdf_or_image', value.format);
    result.format = value.format;
  }
  return result;
}
