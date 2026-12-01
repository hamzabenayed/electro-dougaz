'use client';
import type { ApiOrder } from '../lib/orders';
import { formatMillimes } from '../lib/api';

export function AdminBoxly({
  order,
  city,
  setCity,
  busy,
  refresh
}: {
  order: ApiOrder;
  city: string;
  setCity: (city: string) => void;
  busy: boolean;
  refresh: () => void;
}) {
  const boxly = order.boxly;
  if (!boxly?.enabled && !boxly?.shipment) return null;
  const shipment = boxly.shipment;
  return (
    <section className="admin-panel admin-detail-list" aria-label="Livraison Boxly">
      <header>
        <h2>Livraison Boxly</h2>
      </header>
      {!shipment && order.status === 'pending' ? (
        <>
          <label htmlFor="boxly-city">Ville / localité de livraison (obligatoire)</label>
          <input
            id="boxly-city"
            value={city}
            onChange={(event) => setCity(event.target.value)}
            maxLength={80}
            disabled={busy}
            autoComplete="address-level2"
            aria-describedby="boxly-confirm-help"
          />
          <p id="boxly-confirm-help">
            Confirmer la commande transmettra le nom, le téléphone et l’adresse à Boxly. Vérifiez la
            ville avec le client avant confirmation.
          </p>
          <p>
            À encaisser :{' '}
            {formatMillimes(
              boxly.codMode === 'subtotal' ? order.subtotalMillimes : order.totalMillimes
            )}{' '}
            DT ({boxly.codMode === 'subtotal' ? 'hors frais de livraison' : 'livraison comprise'}).
          </p>
          <p>
            Un colis standard, non ouvrable, sans option fragile. Pour un emballage ou traitement
            spécial, ne confirmez pas via ce flux.
          </p>
        </>
      ) : !shipment ? (
        <p>
          Aucun envoi Boxly associé. Les commandes déjà confirmées ne sont pas transmises
          rétroactivement.
        </p>
      ) : (
        <>
          <p role="status">
            {
              {
                queued: 'En attente de transmission',
                submitting: 'Transmission en cours',
                created: 'Colis créé',
                uncertain: 'Résultat à vérifier auprès de Boxly'
              }[shipment.state]
            }
          </p>
          {shipment.reference ? (
            <p>
              Référence : <strong>{shipment.reference}</strong>
            </p>
          ) : null}
          <p>
            Ville : {shipment.city} · À encaisser : {shipment.cod} DT
          </p>
          {shipment.state === 'uncertain' ? (
            <p role="alert">
              Ne recréez pas le colis. Vérifiez le compte Boxly et contactez le support pour
              réconcilier cette commande. Aucun renvoi automatique.
            </p>
          ) : null}
          <p>
            L’annulation locale est bloquée tant que ce colis doit être réconcilié avec Boxly. Le
            statut de livraison et les encaissements restent gérés séparément.
          </p>
          <button type="button" onClick={refresh} disabled={busy}>
            Actualiser Boxly
          </button>
        </>
      )}
    </section>
  );
}
