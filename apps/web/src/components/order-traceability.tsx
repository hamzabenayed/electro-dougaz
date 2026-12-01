import { orderLabels, type ApiOrder } from '../lib/orders';
import { formatMillimes } from '../lib/api';

type PaymentEntry = {
  id: string;
  kind: string;
  amountMillimes: number;
  actor: string;
  createdAt: string;
};
const moneyLabels: Record<string, string> = {
  collected: 'Collecte',
  received: 'Réception boutique',
  refunded: 'Remboursement'
};

export function OrderTraceability({
  order,
  payments
}: {
  order: ApiOrder;
  payments: PaymentEntry[];
}) {
  const shipment = order.boxly?.shipment;
  const entries = (order.history ?? []).map((event, index) => ({
    id: `order-${index}`,
    at: event.at,
    label: `Commande : ${orderLabels[event.status] ?? event.status}`,
    source:
      event.source === 'boxly'
        ? 'Système — synchronisation Boxly'
        : event.actor
          ? `Boutique — ${event.actor}`
          : 'Boutique / système (historique)',
    observedAt: undefined as string | undefined
  }));
  if (shipment?.queuedAt)
    entries.push({
      id: 'queued',
      at: shipment.queuedAt,
      label: 'Transmission du colis programmée',
      source: 'Boutique — file d’envoi',
      observedAt: undefined
    });
  if (shipment?.reference)
    entries.push({
      id: 'reference',
      at: shipment.updatedAt,
      label: `Référence liée : ${shipment.reference}`,
      source: 'Boxly — réponse de création',
      observedAt: undefined
    });
  const carrier = new Map<string, { status: string; at: string; observedAt?: string }>();
  for (const event of shipment?.tracking?.historique ?? [])
    carrier.set(`${event.statut_apres}:${new Date(event.created_at).toISOString()}`, {
      status: event.statut_apres,
      at: event.created_at
    });
  for (const event of shipment?.eventHistory ?? [])
    carrier.set(`${event.status}:${new Date(event.occurredAt).toISOString()}`, {
      status: event.status,
      at: event.occurredAt,
      observedAt: event.observedAt
    });
  for (const [key, event] of carrier)
    entries.push({
      id: `boxly-${key}`,
      at: event.at,
      label: `Colis : ${event.status}`,
      source: `Boxly — ${shipment?.reference ?? ''}`,
      observedAt: event.observedAt
    });
  for (const entry of payments)
    entries.push({
      id: `payment-${entry.id}`,
      at: entry.createdAt,
      label: `${moneyLabels[entry.kind] ?? entry.kind} : ${formatMillimes(entry.amountMillimes)} DT`,
      source: `Saisie locale${shipment ? ' historique, non synchronisée' : ''} — ${entry.actor}`,
      observedAt: undefined
    });
  entries.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id));
  const date = (value: string) =>
    new Date(value).toLocaleString('fr-TN', { timeZone: 'Africa/Tunis' });
  return (
    <section className="admin-panel report-section">
      <h2>Traçabilité de la commande</h2>
      <p>
        Événements boutique et Boxly, avec leur source. Un statut de livraison ne confirme aucun
        reversement.
      </p>
      {shipment?.eventHistoryTruncated && (
        <p>
          Les 1 000 événements Boxly les plus récents sont affichés. Les événements antérieurs
          restent conservés en base.
        </p>
      )}
      <ol className="activity-list">
        {entries.map((event) => (
          <li key={event.id}>
            <strong>{event.label}</strong>
            <p>{event.source}</p>
            <small>
              {date(event.at)}
              {event.observedAt
                ? ` · Archivé dans notre plateforme le ${date(event.observedAt)}`
                : ''}
            </small>
          </li>
        ))}
      </ol>
      {!entries.length && <p>Aucun événement enregistré.</p>}
    </section>
  );
}
