'use client';
import Image from 'next/image';
import logo from '../../../../public/logo/logo-enhanced.png';
import { formatMillimes } from '../lib/api';
import { orderLabels, type ApiOrder } from '../lib/orders';
import { WebsiteQrCode } from './website-qr-code';

export type DeliveryOrder = ApiOrder & { collectedMillimes: number; refundedMillimes: number };
export function OrderDocument({
  order,
  kind = 'delivery',
  collected = 0,
  refunded = 0,
  onLogoReady
}: {
  order: ApiOrder;
  kind?: 'summary' | 'delivery' | 'combined';
  collected?: number;
  refunded?: number;
  onLogoReady?: () => void;
}) {
  const carrierManaged = Boolean(order.boxly?.shipment || order.carrierManaged);
  const canCollect =
    order.paymentMethod === 'cash_on_delivery' &&
    !['cancelled', 'returned', 'payment_failed'].includes(order.status);
  return (
    <article
      className={`print-document branded-document${kind !== 'delivery' ? ' document-priced' : ''}${(order.items?.length ?? 0) <= 4 ? ' document-short' : ''}`}
    >
      <div className="document-priority document-details">
        <section>
          <h3>Destinataire</h3>
          <strong>
            {order.customer.firstName} {order.customer.lastName}
          </strong>
          <p>{order.customer.phone}</p>
          <p>
            {order.customer.address}
            <br />
            {order.customer.governorate}
          </p>
        </section>
        <section className="document-order-total">
          <h3>Total de la commande</h3>
          <strong>{formatMillimes(order.totalMillimes)} DT</strong>
          <p>Livraison incluse : {formatMillimes(order.deliveryMillimes)} DT</p>
          <p>{order.reference}</p>
        </section>
      </div>
      <header className="document-heading">
        <div className="document-brand">
          <Image
            src={logo}
            alt="Electro Dougaz"
            width={84}
            height={56}
            loading="eager"
            unoptimized
            onLoad={onLogoReady}
            onError={onLogoReady}
          />
          <strong>
            Electro <span>Dougaz</span>
          </strong>
        </div>
        <div>
          <p className="document-kicker">
            {kind === 'combined'
              ? 'Facture / Bon de livraison'
              : kind === 'delivery'
                ? 'Bon de livraison'
                : 'Récapitulatif de commande'}
          </p>
          <strong>{order.reference}</strong>
          <p>
            Commande du{' '}
            {new Date(order.createdAt).toLocaleDateString('fr-TN', { timeZone: 'Africa/Tunis' })}
          </p>
        </div>
      </header>
      <section className="document-status">
        <strong>{orderLabels[order.status] ?? order.status}</strong>
        <p>
          {order.paymentMethod === 'cash_on_delivery'
            ? 'Paiement en espèces à la livraison'
            : 'Paiement par carte'}
        </p>
        <p>{order.items?.reduce((total, item) => total + item.quantity, 0) ?? 0} article(s)</p>
        {order.boxly?.shipment?.reference && (
          <p>Référence Boxly : {order.boxly.shipment.reference}</p>
        )}
      </section>
      <table className="document-items">
        <thead>
          <tr>
            <th>Article / référence</th>
            <th>Qté</th>
            {kind !== 'delivery' && <th>Prix unitaire (DT)</th>}
            {kind !== 'delivery' && <th>Total (DT)</th>}
          </tr>
        </thead>
        <tbody>
          {order.items?.map((item) => (
            <tr key={item.id}>
              <td>
                <strong>{item.productName}</strong>
                {item.sku && <small>{item.sku}</small>}
              </td>
              <td data-label="Quantité">{item.quantity}</td>
              {kind !== 'delivery' && (
                <td data-label="Prix unitaire (DT)">{formatMillimes(item.unitPriceMillimes)}</td>
              )}
              {kind !== 'delivery' && (
                <td data-label="Total (DT)">{formatMillimes(item.lineTotalMillimes)}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="document-settlement">
        <dl className="document-totals">
          <div>
            <dt>Sous-total articles</dt>
            <dd>{formatMillimes(order.subtotalMillimes)} DT</dd>
          </div>
          <div>
            <dt>Frais de livraison</dt>
            <dd>{formatMillimes(order.deliveryMillimes)} DT</dd>
          </div>
          <div>
            <dt>{carrierManaged ? 'Collecte (ancienne saisie locale)' : 'Déjà collecté'}</dt>
            <dd>{formatMillimes(collected)} DT</dd>
          </div>
          {refunded > 0 && (
            <div>
              <dt>Remboursé au client</dt>
              <dd>{formatMillimes(refunded)} DT</dd>
            </div>
          )}
          {carrierManaged ? (
            <div className="document-balance">
              <dt>Encaissement Boxly</dt>
              <dd>À vérifier dans Boxly — non fourni par l’API</dd>
            </div>
          ) : canCollect ? (
            <div className="document-balance">
              <dt>Reste à collecter</dt>
              <dd>{formatMillimes(Math.max(0, order.totalMillimes - collected))} DT</dd>
            </div>
          ) : (
            <div>
              <dt>Encaissement</dt>
              <dd>
                {['cancelled', 'returned'].includes(order.status)
                  ? 'Ne pas encaisser'
                  : 'Vérifier le paiement'}
              </dd>
            </div>
          )}
        </dl>
        {kind !== 'summary' && (
          <div className="document-signatures">
            <section>
              <strong>Remis par le livreur</strong>
              <p>Nom et signature</p>
              <div />
            </section>
            <section>
              <strong>Réceptionné par le client</strong>
              <p>Date : ____ / ____ / ______</p>
              <p>Signature</p>
              <div />
            </section>
          </div>
        )}
      </div>
      <footer className="document-footer">
        <div>
          <strong>Merci pour votre confiance.</strong>
          <p>Electro Dougaz</p>
          <span>electro-dougaz.tn</span>
        </div>
        <figure className="document-qr-block">
          <WebsiteQrCode />
          <figcaption>Scannez pour visiter notre boutique</figcaption>
        </figure>
      </footer>
    </article>
  );
}
