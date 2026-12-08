'use client';

import { useState, useRef, type FormEvent } from 'react';
import { InfoPage, InfoSection } from '../../components/info-page';

import { apiRequest } from '../../lib/api';
import { OrderTimeline, type TrackingResult } from '../../components/order-timeline';

export default function TrackingPage() {
  const [result, setResult] = useState<TrackingResult>();
  const pending = useRef(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function track(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    setResult(undefined);
    const data = new FormData(event.currentTarget);
    try {
      setResult(
        await apiRequest('/orders/track', {
          method: 'POST',
          body: JSON.stringify({ reference: data.get('reference'), phone: data.get('phone') })
        })
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Suivi indisponible');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <InfoPage
      current="/suivi-commande"
      kicker="Votre commande, simplement"
      title="Suivre ma commande"
      description="Retrouvez le dernier statut de votre commande, sans créer de compte. Munissez-vous de votre référence et du téléphone utilisé lors de l’achat."
    >
      <InfoSection icon="search" title="Retrouver votre commande">
        <form
          className="form-card narrow-form tracking-form"
          aria-busy={busy}
          onSubmit={(event) => void track(event)}
        >
          <label>
            <span id="tracking-reference-label">Référence de commande</span>
            <input
              name="reference"
              aria-labelledby="tracking-reference-label"
              aria-describedby="tracking-reference-hint"
              maxLength={40}
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="ED-2026-…"
              required
            />
            <small id="tracking-reference-hint">
              La référence figure sur votre confirmation et votre document de commande.
            </small>
          </label>
          <label>
            Numéro de téléphone
            <input
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              pattern="\+?[0-9 ]{8,16}"
              required
            />
          </label>
          <button className="primary-button" type="submit" disabled={busy}>
            {busy ? 'Recherche en cours…' : 'Afficher le suivi'}
          </button>
        </form>
      </InfoSection>
      {error ? (
        <p className="tracking-feedback" role="alert">
          {error}
        </p>
      ) : null}
      {result ? <OrderTimeline result={result} /> : null}
      <InfoSection icon="shield" title="Un suivi qui protège vos informations">
        <p>
          La référence et le numéro de téléphone associé sont nécessaires pour consulter votre
          commande. Le statut ne constitue pas une localisation en direct du livreur.
        </p>
      </InfoSection>
    </InfoPage>
  );
}
