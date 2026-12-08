import Link from 'next/link';
import { InfoPage, InfoSection } from '../../components/info-page';
export default function LegalPage() {
  return (
    <InfoPage
      current="/mentions-legales"
      kicker="À propos de la boutique"
      title="Mentions légales"
      description="Les informations d’identification de l’éditeur et de l’hébergeur du site, regroupées dans un espace dédié."
      draft
    >
      <InfoSection icon="store" title="Identification de l’éditeur">
        <p>
          Ajoutez ici la raison sociale, la forme juridique, l’adresse, l’identifiant fiscal, le
          registre national des entreprises, les coordonnées du responsable et celles de
          l’hébergeur.
        </p>
      </InfoSection>
      <InfoSection icon="shield" title="Informations à confirmer">
        <p>
          Cette rubrique sera complétée après validation des coordonnées et des informations légales
          de la boutique. Les données non confirmées ne sont pas présentées comme définitives.
        </p>
      </InfoSection>
      <InfoSection icon="mail" title="Joindre la boutique">
        <p>
          Les moyens de contact disponibles et les horaires renseignés par la boutique sont
          accessibles sur notre page de contact.
        </p>
        <Link className="secondary-button" href="/contact">
          Consulter les coordonnées
        </Link>
      </InfoSection>
    </InfoPage>
  );
}
