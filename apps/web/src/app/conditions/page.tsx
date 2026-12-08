import Link from 'next/link';
import { InfoPage, InfoSection } from '../../components/info-page';
export default function TermsPage() {
  return (
    <InfoPage
      current="/conditions"
      kicker="Un achat bien informé"
      title="Conditions générales de vente"
      description="Les repères essentiels de votre achat et les informations à consulter avant de passer commande."
      draft
    >
      <InfoSection icon="orders" title="Le cadre de votre achat">
        <p>
          Les coordonnées légales du vendeur, prix, modalités de commande, livraison, paiement,
          garanties, droits légaux des clients et règlement des litiges doivent être complétés et
          validés avant la mise en production.
        </p>
      </InfoSection>
      <InfoSection icon="search" title="Vos informations pratiques">
        <p>
          En attendant la validation des conditions complètes, retrouvez les informations publiées
          par la boutique dans les rubriques suivantes.
        </p>
        <div className="help-quick-links">
          <Link href="/livraison">
            <span>
              <strong>Livraison et paiement</strong>
              <small>Frais, délai estimé et réception.</small>
            </span>
          </Link>
          <Link href="/garantie">
            <span>
              <strong>Garantie</strong>
              <small>Informations produit et assistance.</small>
            </span>
          </Link>
        </div>
      </InfoSection>
      <InfoSection icon="mail" title="Une précision avant de commander ?">
        <p>Contactez la boutique pour toute question concernant votre achat.</p>
        <Link className="secondary-button" href="/contact">
          Contacter la boutique
        </Link>
      </InfoSection>
    </InfoPage>
  );
}
