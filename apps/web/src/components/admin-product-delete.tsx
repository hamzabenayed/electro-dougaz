'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { adminRequest } from '../lib/admin-api';
import { ApiError } from '../lib/api';

export function AdminProductDelete({
  id,
  name,
  disabled = false,
  onBusyChange
}: Readonly<{
  id: string;
  name: string;
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
}>) {
  const router = useRouter();
  const [allowed, setAllowed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const opened = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let active = true;
    adminRequest<{ role: string }>('/admin/auth/me')
      .then((user) => {
        if (active) setAllowed(['owner', 'manager'].includes(user.role));
      })
      .catch(() => {
        if (active) setAllowed(false);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (confirming) {
      opened.current = true;
      input.current?.focus();
    } else if (opened.current) {
      trigger.current?.focus();
    }
  }, [confirming]);
  async function remove() {
    if (!allowed || disabled || pending.current || confirmation !== 'SUPPRIMER') return;
    pending.current = true;
    setBusy(true);
    onBusyChange?.(true);
    setError('');
    try {
      await adminRequest(`/admin/products/${id}`, { method: 'DELETE' });
    } catch (reason) {
      // A previous request may have committed before its response was lost.
      if (!(reason instanceof ApiError && reason.status === 404)) {
        setError(reason instanceof Error ? reason.message : 'Suppression impossible.');
        pending.current = false;
        setBusy(false);
        onBusyChange?.(false);
        return;
      }
    }
    router.replace('/admin/produits');
    router.refresh();
  }
  if (!allowed) return null;
  return (
    <section className="admin-panel admin-product-delete" aria-labelledby="product-delete-title">
      <h2 id="product-delete-title">Suppression définitive</h2>
      <p>
        Retire « {name} », ses options et ses photos du catalogue. Cette action est irréversible.
        L’historique de stock est conservé. Un produit lié à une commande ne peut pas être supprimé
        : choisissez plutôt « Brouillon — invisible » dans Visibilité.
      </p>
      <p className="field-help">Réservé au propriétaire et aux gestionnaires.</p>
      {error && <p role="alert">{error}</p>}
      <button
        ref={trigger}
        type="button"
        className="admin-danger-button"
        disabled={disabled || busy || confirming}
        aria-expanded={confirming}
        aria-controls="product-delete-confirmation"
        onClick={() => setConfirming(true)}
      >
        Supprimer définitivement ce produit
      </button>
      {confirming && (
        <div id="product-delete-confirmation">
          <label htmlFor="product-delete-word">Saisissez SUPPRIMER pour confirmer</label>
          <input
            ref={input}
            id="product-delete-word"
            value={confirmation}
            autoComplete="off"
            spellCheck={false}
            disabled={disabled || busy}
            onChange={(event) => setConfirmation(event.target.value)}
          />
          <div className="admin-product-delete-actions">
            <button
              type="button"
              className="admin-secondary-button"
              disabled={busy}
              onClick={() => {
                setConfirming(false);
                setConfirmation('');
                setError('');
              }}
            >
              Conserver le produit
            </button>
            <button
              type="button"
              className="admin-danger-button"
              disabled={disabled || busy || confirmation !== 'SUPPRIMER'}
              onClick={() => void remove()}
            >
              {busy ? 'Suppression…' : 'Confirmer la suppression définitive'}
            </button>
          </div>
        </div>
      )}
      {busy && <p role="status">Suppression en cours…</p>}
    </section>
  );
}
