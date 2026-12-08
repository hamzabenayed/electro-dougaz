import Link from 'next/link';
import { AdminIcon } from '../../components/admin-icon';
import { InfoPage, InfoSection } from '../../components/info-page';
import { PublicStoreSettings } from '../../components/public-store-settings';
export default function ContactPage() {
  return (
    <InfoPage
      current="/contact"
      kicker="Parlons de votre projet"
      title="Comment pouvons-nous vous aider ?"
      description="Un conseil avant d’acheter, une question sur votre commande ou besoin d’assistance ? Choisissez le moyen de contact qui vous convient."
    >
      <PublicStoreSettings />
      <div className="contact-options help-quick-links">
        <Link href="/suivi-commande">
          <span className="help-icon">
            <AdminIcon name="orders" />
          </span>
          <span>
            <strong>Suivre une commande</strong>
            <small>Retrouvez son dernier statut.</small>
          </span>
        </Link>
        <Link href="/garantie">
          <span className="help-icon">
            <AdminIcon name="shield" />
          </span>
          <span>
            <strong>Garantie</strong>
            <small>Préparez votre demande d’assistance.</small>
          </span>
        </Link>
      </div>
      <InfoSection icon="check" title="Pour vous aider plus facilement">
        <p>
          Pour une commande existante, préparez sa référence. Pour un conseil produit, indiquez le
          modèle qui vous intéresse. Ne communiquez jamais de mot de passe ni de données de carte
          bancaire.
        </p>
      </InfoSection>
    </InfoPage>
  );
}
