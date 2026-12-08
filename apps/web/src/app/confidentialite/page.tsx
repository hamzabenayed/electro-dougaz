import Link from 'next/link';
import { InfoPage, InfoSection } from '../../components/info-page';
export default function PrivacyPage() {
  return (
    <InfoPage
      current="/confidentialite"
      kicker="Vos données personnelles"
      title="Politique de confidentialité"
      description="Comprendre les informations liées à vos commandes et savoir à qui adresser vos questions."
      draft
    >
      <InfoSection icon="users" title="Données traitées">
        <p>
          La boutique utilisera uniquement les informations nécessaires au traitement, à la
          livraison et au suivi des commandes.
        </p>
      </InfoSection>
      <InfoSection icon="clock" title="Durée et droits">
        <p>
          Les durées de conservation, destinataires, mesures de sécurité et modalités d’exercice des
          droits doivent être renseignés avec le responsable du traitement avant publication.
        </p>
      </InfoSection>
      <InfoSection icon="shield" title="Paiement en ligne">
        <p>
          Les données de carte ne seront jamais saisies ni stockées par la boutique : le paiement en
          ligne sera effectué sur la page sécurisée du prestataire.
        </p>
      </InfoSection>
      <InfoSection icon="mail" title="Une question sur vos données ?">
        <p>
          Contactez la boutique en précisant l’objet de votre demande, sans communiquer de données
          de carte ni de mot de passe.
        </p>
        <Link className="secondary-button" href="/contact">
          Contacter la boutique
        </Link>
      </InfoSection>
    </InfoPage>
  );
}
