import Link from 'next/link';
import { InfoPage, InfoSection } from '../../components/info-page';
import { PublicStoreSettings } from '../../components/public-store-settings';
export default function DeliveryPage() {
  return (
    <InfoPage
      current="/livraison"
      kicker="De la boutique à chez vous"
      title="Livraison et paiement"
      description="Les informations essentielles pour préparer votre commande et recevoir vos articles en toute sérénité."
    >
      <InfoSection icon="truck" title="Livraison en Tunisie">
        <PublicStoreSettings delivery />
      </InfoSection>
      <InfoSection icon="orders" title="Votre commande, étape par étape">
        <ol className="help-steps">
          <li>
            <div>
              <strong>Vos coordonnées</strong>Renseignez votre téléphone et une adresse complète
              lors de la commande.
            </div>
          </li>
          <li>
            <div>
              <strong>Confirmation et préparation</strong>La boutique confirme votre commande et
              prépare les articles.
            </div>
          </li>
          <li>
            <div>
              <strong>Suivi et réception</strong>Consultez le statut avec votre référence de
              commande et votre téléphone.
            </div>
          </li>
        </ol>
        <Link className="secondary-button" href="/suivi-commande">
          Suivre ma commande
        </Link>
      </InfoSection>
      <InfoSection icon="check" title="Paiement">
        <p>
          Le client pourra choisir le paiement en espèces à la livraison ou le paiement par carte
          lorsque ClicToPay sera activé.
        </p>
      </InfoSection>
      <InfoSection icon="products" title="À la réception de votre colis">
        <p>
          Vérifiez l’état apparent du colis lors de sa remise et contactez le magasin rapidement en
          cas d’anomalie.
        </p>
      </InfoSection>
    </InfoPage>
  );
}
