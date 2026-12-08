import type { ReactNode } from 'react';
import Link from 'next/link';
import { PageShell } from './page-shell';
import { AdminIcon, type AdminIconName } from './admin-icon';

const helpLinks = [
  { href: '/contact', label: 'Contact', icon: 'mail' },
  { href: '/livraison', label: 'Livraison et paiement', icon: 'truck' },
  { href: '/garantie', label: 'Garantie', icon: 'shield' },
  { href: '/suivi-commande', label: 'Suivre ma commande', icon: 'orders' },
  { href: '/conditions', label: 'Conditions de vente', icon: 'check' },
  { href: '/confidentialite', label: 'Confidentialité', icon: 'eye' },
  { href: '/mentions-legales', label: 'Mentions légales', icon: 'store' }
] as const;

export function InfoSection({
  title,
  icon,
  children
}: {
  title: string;
  icon: AdminIconName;
  children: ReactNode;
}) {
  return (
    <section className="help-panel">
      <h2>
        <span className="help-icon">
          <AdminIcon name={icon} />
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}

export function InfoPage({
  kicker,
  title,
  children,
  description,
  current,
  draft = false
}: Readonly<{
  kicker: string;
  title: string;
  children: ReactNode;
  description?: string;
  current?: string;
  draft?: boolean;
}>) {
  return (
    <PageShell>
      <article className="info-page help-center">
        <nav className="help-breadcrumb" aria-label="Fil d’Ariane">
          <Link href="/">Accueil</Link>
          <span aria-hidden="true">/</span>
          <span>Aide et informations</span>
        </nav>
        <header className="help-hero">
          <div className="help-hero-mark" aria-hidden="true">
            <AdminIcon
              name={helpLinks.find((link) => link.href === current)?.icon ?? 'shield'}
              size={32}
            />
          </div>
          <div>
            <p className="section-kicker">{kicker}</p>
            <h1>{title}</h1>
            {description && <p className="help-description">{description}</p>}
            <span className="help-signature">
              Electro Dougaz <span aria-hidden="true">·</span> À vos côtés, avant et après votre
              achat
            </span>
          </div>
        </header>
        <div className="help-layout">
          <aside className="help-sidebar">
            <nav aria-label="Aide et informations">
              <h2>Votre espace d’aide</h2>
              {helpLinks.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={current === link.href ? 'page' : undefined}
                >
                  <AdminIcon name={link.icon} />
                  <span>{link.label}</span>
                  <span className="help-nav-arrow" aria-hidden="true">
                    ↗
                  </span>
                </Link>
              ))}
            </nav>
            <div className="help-sidebar-note">
              <AdminIcon name="store" />
              <p>
                Une question sur un article ou une commande ?<br />
                <strong>La boutique vous accompagne.</strong>
              </p>
            </div>
          </aside>
          <div className="help-content">
            {draft && (
              <div className="help-draft" role="note">
                <AdminIcon name="clock" />
                <div>
                  <strong>Informations en cours de validation</strong>
                  <p>Contenu provisoire à valider par le commerçant avant publication.</p>
                </div>
              </div>
            )}
            {children}
          </div>
        </div>
      </article>
    </PageShell>
  );
}
