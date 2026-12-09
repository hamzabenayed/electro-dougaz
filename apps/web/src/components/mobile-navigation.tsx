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
