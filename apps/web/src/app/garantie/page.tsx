import Link from 'next/link';
import { InfoPage, InfoSection } from '../../components/info-page';

export default function WarrantyPage() {
  return (
    <InfoPage
      current="/garantie"
      kicker="Service après-vente"
      title="Garantie"
      description="Gardez les bons documents et contactez la boutique pour être accompagné en cas de problème avec votre produit."
    >
      <InfoSection icon="shield" title="La garantie de votre produit">
        <p>
          Consultez la fiche de votre produit pour connaître la garantie indiquée. Pour toute
          précision sur sa durée et ses conditions, contactez la boutique.
        </p>
      </InfoSection>
      <InfoSection icon="orders" title="Préparer votre demande">
        <ol className="help-steps">
          <li>
            <div>
              <strong>Votre preuve d’achat</strong>Conservez votre facture et votre référence de
              commande.
            </div>
          </li>
          <li>
            <div>
              <strong>Le produit concerné</strong>Indiquez son nom ou son modèle et décrivez le
              problème rencontré.
            </div>
          </li>
          <li>
            <div>
              <strong>Un échange avec la boutique</strong>Contactez-nous pour connaître les
              démarches adaptées à votre produit.
            </div>
          </li>
        </ol>
        <Link className="secondary-button" href="/contact">
          Contacter la boutique
        </Link>
      </InfoSection>
      <InfoSection icon="eye" title="Une question sur la garantie ?">
        <details className="help-faq">
          <summary>Où trouver la durée de garantie ?</summary>
          <p>
            Consultez la fiche du produit. Si cette information n’est pas indiquée, demandez une
            précision à la boutique avant votre achat.
          </p>
        </details>
        <details className="help-faq">
          <summary>Quels documents préparer ?</summary>
          <p>
            Votre facture, la référence de votre commande et une description claire du problème
            permettent à la boutique d’examiner votre demande.
          </p>
        </details>
      </InfoSection>
    </InfoPage>
  );
}
