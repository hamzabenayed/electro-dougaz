'use client';
import { useRef, useState } from 'react';
import type { BoxlyParcelList, BoxlyParcelRecord } from '@electro/contracts';
import type { ApiOrder } from '../lib/orders';
import { adminRequest } from '../lib/admin-api';
import { boxlyFields } from '../lib/boxly';

function CarrierFields({ data }: { data: BoxlyParcelRecord }) {
  return (
    <dl className="admin-boxly-payload">
      <div>
        <dt>Référence Boxly</dt>
        <dd>{data.reference}</dd>
      </div>
      {boxlyFields.map(([key, label]) => (
        <div key={key}>
          <dt>{label}</dt>
          <dd>
            {data[key] === undefined
              ? 'Non fourni par cet endpoint'
              : typeof data[key] === 'boolean'
                ? data[key]
                  ? 'Oui'
                  : 'Non'
                : String(data[key])}
          </dd>
        </div>
      ))}
      {data.client_nom ? (
        <div>
          <dt>Expéditeur</dt>
          <dd>
            {data.client_nom} ({data.client_code})
          </dd>
        </div>
      ) : null}
    </dl>
  );
}

export function AdminBoxlyOperations({
  order,
  busy: parentBusy,
  refresh
}: {
  order: ApiOrder;
  busy: boolean;
  refresh: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reason, setReason] = useState('');
  const [label, setLabel] = useState<BoxlyParcelRecord>();
  const [list, setList] = useState<BoxlyParcelList>();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const shipment = order.boxly?.shipment;
  const disabled = busy || parentBusy || !order.boxly?.enabled;
  async function action(work: () => Promise<void>) {
    if (pending.current || disabled) return;
    pending.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await work();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Action Boxly impossible');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  const path = `/admin/orders/${order.id}/boxly`;
  return (
    <div className="admin-boxly-operations">
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}
      {shipment?.reference ? (
        <>
          <h3>Suivi transporteur</h3>
          <p>
            Source : API Boxly. Les codes non reconnus sont affichés sans modifier la commande.
            L’historique permanent est disponible dans « Traçabilité de la commande ». Paiements,
            manifestes et réclamations restent gérés sur{' '}
            <a href="https://delivery.boxly.tn/" target="_blank" rel="noopener noreferrer">
              Boxly
            </a>
            .
          </p>
          <p>
            Dernière synchronisation :{' '}
            {shipment.syncedAt ? new Date(shipment.syncedAt).toLocaleString('fr-TN') : 'jamais'}.
            {order.boxly?.autoTrackingEnabled
              ? ' Le serveur vérifie automatiquement le suivi. Rechargez la page pour voir les changements ; cette page ne se rafraîchit pas automatiquement.'
              : ' Le suivi est actualisé à votre demande.'}
          </p>
          {shipment.trackingErrorCode ? (
            <p role="alert">
              Le dernier contrôle du suivi n’a pas pu être appliqué. Les informations affichées
              peuvent être anciennes. Vérifiez Boxly ou synchronisez à nouveau.
            </p>
          ) : null}
          {shipment.tracking ? (
            <>
              <p>
                Statut Boxly : <strong>{shipment.tracking.statut}</strong>
                {shipment.tracking.tentatives_livraison !== undefined
                  ? ` · Tentatives : ${shipment.tracking.tentatives_livraison}`
                  : ''}
              </p>
              {shipment.tracking.date_livraison ? (
                <p>
                  Livraison : {new Date(shipment.tracking.date_livraison).toLocaleString('fr-TN')}
                </p>
              ) : null}
              <ol aria-label="Historique Boxly">
                {shipment.tracking.historique.map((event, index) => (
                  <li key={`${event.created_at}-${index}`}>
                    {event.statut_apres} — {new Date(event.created_at).toLocaleString('fr-TN')}
                  </li>
                ))}
              </ol>
            </>
          ) : null}
          <div className="admin-toolbar">
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                void action(async () => {
                  await adminRequest(`${path}/tracking`, { method: 'POST', body: '{}' });
                  refresh();
                  setNotice('Suivi Boxly actualisé.');
                })
              }
            >
              Synchroniser le suivi
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                void action(async () => {
                  setLabel(undefined);
                  setLabel(
                    await adminRequest<BoxlyParcelRecord>(`${path}/bordereau`, {
                      method: 'POST',
                      body: JSON.stringify({ format: 'pdf' })
                    })
                  );
                })
              }
            >
              Consulter les données du bordereau
            </button>
          </div>
          {label ? (
            <details className="admin-boxly-preview" open>
              <summary>Données retournées par Boxly</summary>
              <p>
                Comparez ces valeurs avec la requête enregistrée ci-dessus. Un champ absent de cette
                réponse ne prouve pas qu’il manque dans le compte Boxly. L’API documentée renvoie
                des données, pas un fichier PDF ni une étiquette officielle.
              </p>
              <CarrierFields data={label} />
            </details>
          ) : null}
          <details className="admin-boxly-preview">
            <summary>Annuler le colis chez Boxly</summary>
            <p>
              Réservé au propriétaire / gestionnaire. Boxly doit encore indiquer en_attente.
              Vérifiez que le colis est physiquement en boutique. Cette action ne rembourse pas le
              client et ne modifie pas le stock.
            </p>
            {shipment.cancellationState ? (
              <p role="status">
                {shipment.cancellationState === 'confirmed'
                  ? 'Annulation confirmée par Boxly. Vous pouvez ensuite annuler la commande locale si son statut le permet et si les articles sont bien disponibles.'
                  : 'Annulation en cours ou résultat incertain : vérifiez auprès de Boxly. Aucun nouvel envoi automatique.'}
              </p>
            ) : (
              <>
                <label htmlFor="boxly-cancel-reason">Raison (optionnelle)</label>
                <input
                  id="boxly-cancel-reason"
                  maxLength={500}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
                <button
                  type="button"
                  className="admin-danger-button"
                  disabled={
                    disabled ||
                    shipment.state !== 'created' ||
                    !['confirmed', 'preparing'].includes(order.status)
                  }
                  onClick={() => {
                    if (
                      !window.confirm(
                        'Annuler ce colis chez Boxly ? Aucun changement de stock ou remboursement ne sera effectué.'
                      )
                    )
                      return;
                    void action(async () => {
                      try {
                        await adminRequest(`${path}/cancel`, {
                          method: 'POST',
                          body: JSON.stringify(reason.trim() ? { raison: reason.trim() } : {})
                        });
                        setNotice('Annulation Boxly confirmée.');
                      } finally {
                        refresh();
                      }
                    });
                  }}
                >
                  Confirmer l’annulation Boxly
                </button>
              </>
            )}
          </details>
        </>
      ) : null}
      <details className="admin-boxly-preview">
        <summary>Rechercher dans le compte Boxly</summary>
        <p>
          Recherche manuelle, sans création ni rattachement automatique. Utile pour vérifier un
          envoi incertain. Les champs non renvoyés restent signalés comme non fournis.
        </p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void action(async () => {
              setList(undefined);
              setList(
                await adminRequest<BoxlyParcelList>('/admin/boxly/parcels', {
                  method: 'POST',
                  body: JSON.stringify({
                    ...(search.trim() ? { search: search.trim() } : {}),
                    ...(status.trim() ? { statut: status.trim() } : {}),
                    ...(from ? { date_debut: from } : {}),
                    ...(to ? { date_fin: to } : {}),
                    per_page: 20
                  })
                })
              );
            });
          }}
        >
          <fieldset className="admin-form-grid admin-boxly-fields" disabled={disabled}>
            <legend>Filtres Boxly</legend>
            <label>
              Nom ou recherche
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                maxLength={120}
              />
            </label>
            <label>
              Statuts Boxly, séparés par virgule
              <input
                value={status}
                onChange={(event) => setStatus(event.target.value)}
                placeholder="en_attente,livre"
                maxLength={500}
                pattern="[a-zA-Z0-9_,\-]+"
              />
            </label>
            <label>
              Depuis le
              <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
            </label>
            <label>
              Jusqu’au
              <input
                type="date"
                value={to}
                min={from || undefined}
                onChange={(event) => setTo(event.target.value)}
              />
            </label>
            <button type="submit" className="admin-secondary-button">
              Rechercher les colis
            </button>
          </fieldset>
        </form>
        {list ? (
          <>
            <p>
              {list.total} résultat(s), page {list.current_page}/{list.last_page}.{' '}
              {list.last_page > 1
                ? 'Affinez les filtres : le paramètre de pagination n’est pas précisé par Boxly.'
                : ''}
            </p>
            {!list.data.length ? (
              <p>Aucun colis trouvé.</p>
            ) : (
              list.data.map((item) => (
                <details key={item.reference} className="admin-boxly-preview">
                  <summary>
                    {item.reference} · {item.statut ?? 'Statut non fourni'}
                  </summary>
                  <CarrierFields data={item} />
                </details>
              ))
            )}
          </>
        ) : null}
      </details>
      <p>
        Le statut de commande, le stock et les encaissements restent indépendants du suivi Boxly.
        Aucune remise de fonds n’est déduite du statut « livré ».
      </p>
    </div>
  );
}
