'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AdminIcon } from './admin-icon';
import { MobileCartButton } from './cart-controls';

export function MobileNavigation() {
  const pathname = usePathname();
  if (!pathname || pathname === '/admin' || pathname.startsWith('/admin/')) return null;

  const links = [
    { href: '/', label: 'Accueil', icon: 'store' as const, active: pathname === '/' },
    {
      href: '/#categories',
      label: 'Catégories',
      icon: 'categories' as const,
      active: pathname.startsWith('/categories/') || pathname === '/recherche'
    },
    {
      href: '/suivi-commande',
      label: 'Suivi',
      icon: 'truck' as const,
      active: pathname === '/suivi-commande'
    }
  ];

  return (
    <nav className="mobile-bottom-nav" aria-label="Navigation mobile">
      {links.map(({ href, label, icon, active }) => (
        <Link
          key={href}
          href={href}
          onClick={(event) => {
            // Next's same-URL navigation does not scroll again after the user
            // leaves this section. Keep normal routing and modified clicks intact.
            if (
              href !== '/#categories' ||
              pathname !== '/' ||
              window.location.hash !== '#categories' ||
              event.defaultPrevented ||
              event.button !== 0 ||
              event.metaKey ||
              event.ctrlKey ||
              event.shiftKey ||
              event.altKey
            )
              return;

            // Streaming can briefly retain a hidden copy of the homepage.
            const section = Array.from(document.querySelectorAll<HTMLElement>('#categories')).find(
              (element) => element.getClientRects().length > 0
            );
            if (!section) return;
            event.preventDefault();
            // Use the site's CSS scroll behavior, including reduced-motion preferences.
            section.scrollIntoView({ block: 'start' });
          }}
          className={active ? 'active' : undefined}
          aria-current={active ? 'page' : undefined}
        >
          <AdminIcon name={icon} size={22} />
          <span>{label}</span>
        </Link>
      ))}
      <MobileCartButton active={pathname === '/panier' || pathname === '/commande'} />
    </nav>
  );
}
