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

export function parcelResponse(value: unknown): BoxlyParcelRecord {
  if (!isRecord(value) || !isReference(value.reference)) return invalidBoxly();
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
    if (typeof value[key] !== 'string' || value[key].length > 4000) return invalidBoxly();
    result[key] = value[key];
  }
  if (value.statut !== undefined) {
    if (!isStatus(value.statut)) return invalidBoxly();
    result.statut = value.statut;
  }
  if (value.cod !== undefined) {
    if (
      (typeof value.cod !== 'string' && typeof value.cod !== 'number') ||
      !/^\d+(\.\d{1,3})?$/.test(String(value.cod)) ||
      !Number.isFinite(Number(value.cod))
    )
      return invalidBoxly();
    result.cod = String(value.cod);
  }
  for (const key of ['poids', 'nb_pieces'] as const) {
    if (value[key] === undefined || value[key] === null) continue;
    if (
      typeof value[key] !== 'number' ||
      !Number.isFinite(value[key]) ||
      value[key] <= 0 ||
      (key === 'nb_pieces' && !Number.isSafeInteger(value[key]))
    )
      return invalidBoxly();
    result[key] = value[key];
  }
  for (const key of ['fragile', 'ouvrable'] as const) {
    if (value[key] === undefined || value[key] === null) continue;
    if (typeof value[key] !== 'boolean') return invalidBoxly();
    result[key] = value[key];
  }
  if (value.type !== undefined) {
    if (typeof value.type !== 'string' || !['livraison', 'echange', 'retour'].includes(value.type))
      return invalidBoxly();
    result.type = value.type as BoxlyParcelRecord['type'];
  }
  if (value.format !== undefined) {
    if (value.format !== 'pdf' && value.format !== 'image') return invalidBoxly();
    result.format = value.format;
  }
  return result;
}
