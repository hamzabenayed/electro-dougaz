'use client';

import { useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import type { PublicSettings } from '../lib/settings';
import { orderWhatsappMessage, whatsappChatHref } from '../lib/whatsapp';
import { AdminIcon } from './admin-icon';

// Mounted only after the customer has successfully looked up an existing order.
// Fetch only public settings; never forward tracking credentials or customer data.
export function OrderWhatsappSupport({ reference }: { reference: string }) {
  const [number, setNumber] = useState('');
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  useEffect(() => {
    const controller = new AbortController();
    apiRequest<PublicSettings>('/settings', { signal: controller.signal })
      .then((settings) => {
        if (controller.signal.aborted) return;
        setNumber(settings?.whatsapp ?? '');
        setState('ready');
      })
      .catch(() => {
        if (!controller.signal.aborted) setState('error');
      });
    return () => controller.abort();
  }, []);
  const href = whatsappChatHref(number, orderWhatsappMessage(reference));
  return (
    <section className="whatsapp-panel" aria-label="Assistance pour cette commande">
      <h3>Une question sur votre commande ?</h3>
      <div className="whatsapp-actions">
        {href && (
          <a className="secondary-button" href={href} target="_blank" rel="noopener noreferrer">
            <AdminIcon name="message" />
            Contacter la boutique sur WhatsApp
            <span className="sr-only"> (nouvel onglet)</span>
          </a>
        )}
        <a className="secondary-button" href="/contact">
          {href ? 'Autres moyens de contact' : 'Contacter la boutique'}
        </a>
      </div>
      {state === 'loading' && <p role="status">Chargement du contact WhatsApp…</p>}
      {state === 'error' && (
        <p role="status">WhatsApp est momentanément indisponible. Utilisez la page contact.</p>
      )}
      {href && (
        <p>
          Seule votre référence de commande est incluse. Vous devez envoyer le message dans WhatsApp
          ; cette action ne modifie pas votre commande.
        </p>
      )}
    </section>
  );
}
