'use client';
import type { BoxlyCreationPayload } from '@electro/contracts';
import type { ApiOrder } from '../lib/orders';
import { formatMillimes } from '../lib/api';
import { boxlyDraftErrors, boxlyFields, boxlyPreview, type BoxlyDraft } from '../lib/boxly';
import { AdminBoxlyOperations } from './admin-boxly-operations';

function PayloadDetails({ payload }: { payload: BoxlyCreationPayload }) {
  return (
    <dl className="admin-boxly-payload">
      {boxlyFields.map(([key, label]) => {
        const value = payload[key];
        return (
          <div key={key}>
            <dt>
              {label}
              <code>{key}</code>
            </dt>
            <dd>
              {value === undefined || value === null || value === ''
                ? 'Non transmis'
                : typeof value === 'boolean'
                  ? value
                    ? 'Oui'
                    : 'Non'
                  : String(value)}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

export function AdminBoxly({
  order,
  city,
  setCity,
  parcel,
  setParcel,
  busy,
  refresh
}: {
  order: ApiOrder;
  city: string;
  setCity: (city: string) => void;
  parcel: BoxlyDraft;
  setParcel: (parcel: BoxlyDraft) => void;
  busy: boolean;
  refresh: () => void;
}) {
  const boxly = order.boxly;
  if (!boxly?.enabled && !boxly?.shipment) return null;
  const shipment = boxly.shipment;
  const errors = boxlyDraftErrors(parcel);
  return (
    <section className="admin-panel admin-boxly" aria-label="Livraison Boxly">
      <header>
        <h2>Livraison Boxly</h2>
      </header>
      {!shipment && order.status === 'pending' ? (
        <>
          <p id="boxly-confirm-help">
            À la confirmation, ces informations seront envoyées à Boxly. Vérifiez le destinataire,
            l’adresse, le montant et les options ci-dessous.
          </p>
          <fieldset
            disabled={busy}
            className="admin-form-grid admin-boxly-fields"
            aria-describedby="boxly-confirm-help boxly-errors"
          >
            <legend>Détails du colis à préparer</legend>
            <label htmlFor="boxly-city">
              Ville / localité de livraison (obligatoire)
              <input
                id="boxly-city"
                value={city}
                onChange={(event) => setCity(event.target.value)}
                maxLength={80}
                autoComplete="address-level2"
              />
            </label>
            <label htmlFor="boxly-phone2">
              Deuxième téléphone (optionnel)
              <input
                id="boxly-phone2"
                type="tel"
                inputMode="tel"
                value={parcel.phone2}
                onChange={(event) => setParcel({ ...parcel, phone2: event.target.value })}
                maxLength={24}
                autoComplete="off"
                placeholder="Ex. 55 443 322"
              />
            </label>
            <label htmlFor="boxly-pieces">
              Nombre de pièces (nb_pieces)
              <input
                id="boxly-pieces"
                type="number"
                min="1"
                max="100"
                step="1"
                value={parcel.pieces}
                onChange={(event) => setParcel({ ...parcel, pieces: event.target.value })}
              />
              <small>
                Valeur déclarée à Boxly ; vérifiez la préparation physique. Non calculée depuis les
                quantités commandées.
              </small>
            </label>
            <label htmlFor="boxly-weight">
              Poids (optionnel, unité Boxly)
              <input
                id="boxly-weight"
                inputMode="decimal"
                value={parcel.weight}
                onChange={(event) => setParcel({ ...parcel, weight: event.target.value })}
                maxLength={12}
                placeholder="Ex. 1,2"
              />
              <small>
                La documentation fournie ne précise pas l’unité. Confirmez-la avec Boxly ; sinon
                laissez vide. Aucun poids inventé.
              </small>
            </label>
            <label htmlFor="boxly-nature" className="full-field">
              Nature / contenu du colis (optionnel)
              <textarea
                id="boxly-nature"
                rows={3}
                maxLength={1000}
                value={parcel.nature}
                onChange={(event) => setParcel({ ...parcel, nature: event.target.value })}
              />
              <small>
                Prérempli depuis les articles ; modifiable avant envoi. {parcel.nature.length}/1000
                caractères.
              </small>
            </label>
            <label htmlFor="boxly-notes" className="full-field">
              Notes pour Boxly (optionnel)
              <textarea
                id="boxly-notes"
                rows={3}
                maxLength={2000}
                value={parcel.notes}
                onChange={(event) => setParcel({ ...parcel, notes: event.target.value })}
              />
              <small>
                La référence de commande facilite le rapprochement manuel. Ne saisissez aucun code
                d’accès ou donnée de paiement.
              </small>
            </label>
            <label className="admin-boxly-check">
              <input
                type="checkbox"
                checked={parcel.fragile}
                onChange={(event) => setParcel({ ...parcel, fragile: event.target.checked })}
              />
              Colis fragile
            </label>
            <label className="admin-boxly-check">
              <input
                type="checkbox"
                checked={parcel.openable}
                onChange={(event) => setParcel({ ...parcel, openable: event.target.checked })}
              />
              Ouverture autorisée (ouvrable)
            </label>
          </fieldset>
          <div id="boxly-errors" aria-live="polite">
            {errors.length ? (
              <ul role="alert">
                {errors.map((error) => (
                  <li key={error}>{error}</li>
                ))}
              </ul>
            ) : null}
          </div>
          <p>
            À encaisser :{' '}
            <strong>
              {formatMillimes(
                boxly.codMode === 'subtotal' ? order.subtotalMillimes : order.totalMillimes
              )}{' '}
              DT
            </strong>{' '}
            ({boxly.codMode === 'subtotal' ? 'hors frais de livraison' : 'livraison comprise'}).
            Type : livraison. Les échanges et retours nécessitent un flux distinct.
          </p>
          {!errors.length ? (
            <details className="admin-boxly-preview" open>
              <summary>Vérifier les 14 champs avant confirmation</summary>
              <PayloadDetails payload={boxlyPreview(order, city, parcel)} />
            </details>
          ) : null}
          <p>
            Les champs optionnels laissés vides ne sont pas transmis. Les noms, téléphone principal,
            adresse et gouvernorat viennent de la commande ; le COD est calculé par le serveur.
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
          {shipment.carrierStatus ? (
            <p>Dernier statut connu : {shipment.carrierStatus} (pas un suivi en direct).</p>
          ) : null}
          {shipment.state === 'uncertain' ? (
            <p role="alert">
              Ne recréez pas le colis. Vérifiez le compte Boxly et contactez le support pour
              réconcilier cette commande. Aucun renvoi automatique.
            </p>
          ) : null}
          <details className="admin-boxly-preview" open>
            <summary>Données enregistrées pour cet envoi</summary>
            <p>
              Copie exacte de notre requête, pas une confirmation de chaque champ enregistré chez
              Boxly. Un ancien envoi n’est ni complété ni renvoyé automatiquement.
            </p>
            {shipment.submittedPayload ? (
              <PayloadDetails payload={shipment.submittedPayload} />
            ) : (
              <p>Copie détaillée indisponible. Vérifiez que la nouvelle API est déployée.</p>
            )}
          </details>
          <p>
            L’annulation locale reste bloquée tant que Boxly n’a pas confirmé l’annulation du colis.
            Livraison, stock et encaissements sont gérés séparément.
          </p>
          <button
            type="button"
            className="admin-secondary-button"
            onClick={refresh}
            disabled={busy}
          >
            Actualiser l’envoi
          </button>
          <p>
            Recharge notre résultat de transmission uniquement. Utilisez « Synchroniser le suivi »
            pour interroger Boxly.
          </p>
        </>
      )}
      <AdminBoxlyOperations key={order.id} order={order} busy={busy} refresh={refresh} />
    </section>
  );
}
