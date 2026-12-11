import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { CartProvider } from '../components/cart-context';
import { CartDrawer } from '../components/cart-drawer';
import { PerformanceMonitor } from '../components/performance-monitor';
import { MobileNavigation } from '../components/mobile-navigation';
import './styles.css';
import './cart-drawer.css';
import './storefront-features.css';
import './commerce-enhancements.css';
import './promotion-showcase.css';
import './storefront-hero.css';
import './store-search.css';
import './catalog-cards.css';
import './help-center.css';
import './mobile-navigation.css';
import './catalog-browser.css';
import './whatsapp-actions.css';

export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export const metadata: Metadata = {
  title: {
    default: 'Electro Dougaz',
    template: '%s | Electro Dougaz'
  },
  description: 'Electronics, delivered across Tunisia.'
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="fr">
      <body>
        <PerformanceMonitor />
        <CartProvider>
          {children}
          <MobileNavigation />
          <CartDrawer />
        </CartProvider>
      </body>
    </html>
  );
}
