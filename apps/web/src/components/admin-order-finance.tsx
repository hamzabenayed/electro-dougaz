'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { adminRequest } from '../lib/admin-api';
import { formText } from '../lib/form-text';
import { formatMillimes } from '../lib/api';
import type { ApiOrder } from '../lib/orders';
import { OrderTraceability } from './order-traceability';
import { OrderDocument } from './order-document';
type Entry = {
  id: string;
  kind: string;
  amountMillimes: number;
  note: string;
  actor: string;
  createdAt: string;
};
const kinds: Record<string, string> = {
  collected: 'Collecte par le livreur',
  received: 'Réception par la boutique',
  refunded: 'Remboursement au client'
};
export function AdminOrderFinance({ order }: { order: ApiOrder }) {
  const carrierManaged = Boolean(order.boxly?.shipment || order.carrierManaged);
  const [entries, setEntries] = useState<Entry[]>([]),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [loaded, setLoaded] = useState(false),
    [revision, setRevision] = useState(0);
  const attempt = useRef<{ fingerprint: string; key: string } | undefined>(undefined);
  const pending = useRef(false);
  const [document, setDocument] = useState('combined');
  const [logoReady, setLogoReady] = useState(false);
  useEffect(() => {
    let active = true;
    setLoaded(false);
    adminRequest<Entry[]>(`/admin/orders/${order.id}/payments`)
      .then((e) => {
        if (active) {
          setEntries(e);
          setLoaded(true);
        }
      })
      .catch((e: unknown) => {
        if (active) setError(e instanceof Error ? e.message : 'Paiements indisponibles');
      });
    return () => {
      active = false;
    };
  }, [order.id, revision]);
  async function record(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending.current || carrierManaged) return;
    const form = e.currentTarget,
      data = new FormData(form);
    const amount = formText(data.get('amount')).replace(',', '.');
    if (!/^\d+(\.\d{1,3})?$/.test(amount)) {
      setError('Montant en DT, avec trois décimales maximum.');
      return;
    }
    const body = {
      kind: formText(data.get('kind')),
      amountMillimes: Math.round(Number(amount) * 1000),
      note: formText(data.get('note')).trim()
    };
    const fingerprint = JSON.stringify(body);
    if (attempt.current?.fingerprint !== fingerprint)
      attempt.current = { fingerprint, key: crypto.randomUUID() };
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await adminRequest(`/admin/orders/${order.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({ ...body, requestKey: attempt.current.key })
      });
      attempt.current = undefined;
      form.reset();
      setRevision((v) => v + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Enregistrement impossible');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  const sum = (kind: string) =>
    entries.filter((e) => e.kind === kind).reduce((n, e) => n + e.amountMillimes, 0);
  return (
    <>
      <section className="admin-panel report-section">
        <h2>{carrierManaged ? 'Finances gérées dans Boxly' : 'Paiements et reversements'}</h2>
        {carrierManaged ? (
          <p>
            Encaissements, frais et reversements sont à consulter dans Boxly. Ces informations ne
            sont pas fournies par son API : aucun solde Boxly n’est calculé ici. Les anciennes
            saisies ci-dessous sont conservées en lecture seule, pas synchronisées.
            <br />
            <a href="https://delivery.boxly.tn/" target="_blank" rel="noopener noreferrer">
              Ouvrir Boxly
            </a>
          </p>
        ) : (
          <p>
            Enregistrez uniquement des mouvements réellement vérifiés. Un paiement collecté par le
            livreur n’est pas encore reçu par la boutique.
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        {(!carrierManaged || entries.length > 0) && (
          <div className="report-metrics">
            {Object.entries(kinds).map(([key, label]) => (
              <p key={key}>
                {label}
                <br />
                <strong>{formatMillimes(sum(key))} DT</strong>
              </p>
            ))}
          </div>
        )}
        {carrierManaged ? null : ['delivered', 'returned'].includes(order.status) ? (
          <form className="report-filters" onSubmit={(e) => void record(e)}>
            <label>
              Mouvement
              <select name="kind">
                {Object.entries(kinds).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Montant (DT)
              <input name="amount" inputMode="decimal" required placeholder="Ex. 150,000" />
            </label>
            <label>
              Référence / motif
              <input
                name="note"
                required
                minLength={3}
                maxLength={300}
                placeholder="Bordereau livreur ou motif du remboursement"
              />
            </label>
            <button className="admin-primary-button" disabled={busy || !loaded}>
              {busy ? 'Enregistrement…' : 'Enregistrer le mouvement'}
            </button>
          </form>
        ) : (
          <p>
            Les mouvements sont disponibles après livraison. Les droits de gestion sont nécessaires.
          </p>
        )}
        <ol className="activity-list">
          {entries.map((e) => (
            <li key={e.id}>
              <strong>
                {kinds[e.kind]} · {formatMillimes(e.amountMillimes)} DT
              </strong>
              <p>{e.note}</p>
              <small>
                {new Date(e.createdAt).toLocaleString('fr-TN', { timeZone: 'Africa/Tunis' })} ·{' '}
                {e.actor}
              </small>
            </li>
          ))}
        </ol>
        {loaded && !entries.length && (
          <p>
            {carrierManaged
              ? 'Aucune ancienne saisie locale. Cela ne signifie pas que Boxly n’a rien encaissé.'
              : 'Aucun mouvement enregistré.'}
          </p>
        )}
      </section>
      <OrderTraceability order={order} payments={entries} />
      <section className="admin-panel report-section">
        <h2>Documents</h2>
        <div className="admin-toolbar">
          <label>
            Document
            <select value={document} onChange={(e) => setDocument(e.target.value)}>
              <option value="combined">Facture / Bon de livraison</option>
              <option value="summary">Récapitulatif de commande</option>
              <option value="delivery">Bon de livraison</option>
            </select>
          </label>
          <button
            className="admin-primary-button"
            disabled={!loaded || !logoReady || busy}
            onClick={() => window.print()}
          >
            Imprimer / Enregistrer en PDF
          </button>
        </div>
        <p>
          Choisissez A4 portrait, une page par feuille et taille réelle (100 %). Le document occupe
          toute la largeur imprimable et la moitié supérieure de la feuille pour une commande
          courte, avec le destinataire et le total en tête. Le QR code ouvre le site de la boutique.
          Dans les paramètres d’impression du navigateur, décochez « En-têtes et pieds de page »
          pour ne pas imprimer le lien privé de la commande, la date et le titre de la page. Les
          commandes longues continuent sur les pages suivantes.
        </p>
        {loaded ? (
          <OrderDocument
            order={order}
            kind={
              document === 'combined'
                ? 'combined'
                : document === 'delivery'
                  ? 'delivery'
                  : 'summary'
            }
            collected={sum('collected')}
            refunded={sum('refunded')}
            onLogoReady={() => setLogoReady(true)}
          />
        ) : (
          <p>Chargement des montants du document…</p>
        )}
      </section>
    </>
  );
}
