'use client';
import { useEffect, useState } from 'react';
import { apiRequest, formatMillimes } from '../lib/api';
import type { PublicSettings } from '../lib/settings';
import { AdminIcon } from './admin-icon';
import { whatsappChatHref } from '../lib/whatsapp';

export function PublicStoreSettings({ delivery = false }: { delivery?: boolean }) {
  const [settings, setSettings] = useState<PublicSettings>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    apiRequest<PublicSettings>('/settings')
      .then((value) => {
        if (active) setSettings(value);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  if (error)
    return (
      <div className="help-state" role="status">
        <p>Informations momentanément indisponibles. Veuillez réessayer.</p>
        <button
          className="secondary-button"
          onClick={() => {
            setError(false);
            setAttempt((value) => value + 1);
          }}
        >
          Réessayer
        </button>
      </div>
    );
  if (!settings)
    return (
      <p className="help-state" role="status">
        Chargement des informations…
      </p>
    );
  if (delivery)
    return (
      <>
        <dl className="delivery-facts">
          <div>
            <dt>Frais de livraison</dt>
            <dd>{formatMillimes(settings.deliveryMillimes)} DT</dd>
          </div>
          <div>
            <dt>Délai estimé</dt>
            <dd>{settings.deliveryEstimate || 'À confirmer avec la boutique'}</dd>
          </div>
        </dl>
        <p>Le montant final est indiqué lors de la confirmation de votre commande.</p>
      </>
    );
  const phone = settings.phone.replace(/[^+0-9]/g, '');
  const hasPhone = /^\+?[0-9]{8,15}$/.test(phone);
  const whatsappHref = whatsappChatHref(settings.whatsapp);
  const hasEmail = /^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/.test(settings.contactEmail);
  const hasDetails =
    hasPhone || whatsappHref || hasEmail || settings.address || settings.openingHours;
  return (
    <div className="public-store-details">
      <div className="contact-channel-grid">
        {hasPhone && (
          <a className="contact-channel" href={`tel:${phone}`}>
            <span className="help-icon">
              <AdminIcon name="phone" />
            </span>
            <strong>Par téléphone</strong>
            <span className="contact-value">{settings.phone}</span>
            <small>Parlons de votre besoin avec la boutique.</small>
          </a>
        )}
        {whatsappHref && (
          <a
            className="contact-channel"
            href={whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
          >
            <span className="help-icon">
              <AdminIcon name="message" />
            </span>
            <strong>Sur WhatsApp</strong>
            <span className="contact-value">Écrire à la boutique ↗</span>
            <small>Pour vos questions et vos demandes d’assistance.</small>
          </a>
        )}
        {hasEmail && (
          <a
            className="contact-channel"
            href={`mailto:${encodeURIComponent(settings.contactEmail)}`}
          >
            <span className="help-icon">
              <AdminIcon name="mail" />
            </span>
            <strong>Par e-mail</strong>
            <span className="contact-value">{settings.contactEmail}</span>
            <small>Précisez votre référence si vous avez déjà commandé.</small>
          </a>
        )}
      </div>
      {(settings.address || settings.openingHours) && (
        <section className="help-panel contact-store">
          <h2>
            <span className="help-icon">
              <AdminIcon name="store" />
            </span>
            Retrouvez-nous en boutique
          </h2>
          {settings.address && (
            <>
              <address>{settings.address}</address>
              <a
                className="secondary-button"
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(settings.address)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Voir l’adresse sur Google Maps ↗
              </a>
            </>
          )}
          {settings.openingHours && (
            <div className="contact-hours">
              <strong>
                <AdminIcon name="clock" />
                Horaires d’ouverture
              </strong>
              <p>{settings.openingHours}</p>
            </div>
          )}
        </section>
      )}
      {!hasDetails && (
        <p className="help-state">Les coordonnées du magasin seront bientôt disponibles.</p>
      )}
    </div>
  );
}
