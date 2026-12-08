import Link from 'next/link';
import { InfoPage } from '../../components/info-page';

export default function WarrantyPage() {
  return (
    <InfoPage kicker="Service après-vente" title="Garantie">
      <h2>La garantie de votre produit</h2>
      <p>
        Consultez la fiche de votre produit pour connaître la garantie indiquée. Pour toute
        précision sur sa durée et ses conditions, contactez la boutique.
      </p>
      <h2>Contacter le service après-vente</h2>
      <p>
        Conservez votre facture et votre référence de commande. Communiquez-les à la boutique avec
        une description du problème pour obtenir une assistance.
      </p>
      <Link className="secondary-button" href="/contact">
        Contacter la boutique
      </Link>
    </InfoPage>
  );
}
