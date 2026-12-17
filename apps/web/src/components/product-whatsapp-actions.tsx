import { AdminIcon } from './admin-icon';
import {
  productWhatsappMessage,
  whatsappChatHref,
  whatsappShareHref,
  type ProductWhatsappContext
} from '../lib/whatsapp';

export function ProductWhatsappActions({
  product,
  number
}: {
  product: ProductWhatsappContext;
  number?: string;
}) {
  const enquiry = whatsappChatHref(number, productWhatsappMessage(product));
  return (
    <section className="whatsapp-panel" aria-label="Questions et partage du produit">
      <h2>Une question sur ce produit ?</h2>
      <div className="whatsapp-actions">
        {enquiry ? (
          <a className="secondary-button" href={enquiry} target="_blank" rel="noopener noreferrer">
            <AdminIcon name="message" />
            Poser une question sur WhatsApp
            <span className="sr-only"> (nouvel onglet)</span>
          </a>
        ) : (
          <a className="secondary-button" href="/contact">
            Contacter la boutique
          </a>
        )}
        <a
          className="secondary-button"
          href={whatsappShareHref(productWhatsappMessage(product, false))}
          target="_blank"
          rel="noopener noreferrer"
        >
          Partager sur WhatsApp
          <span className="sr-only"> (nouvel onglet)</span>
        </a>
      </div>
      <p>
        Le message est préparé dans WhatsApp : vous choisissez de l’envoyer. Pour commander,
        utilisez « Acheter maintenant » sur WhatsApp ou le panier du site.
      </p>
    </section>
  );
}
