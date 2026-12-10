import type { ReactNode } from 'react';
import { InnerHeader } from './inner-header';
import { SiteFooter } from './site-footer';

export function PageShell({
  children,
  className = ''
}: Readonly<{ children: ReactNode; className?: string }>) {
  return (
    <div className={`site-shell ${className}`}>
      <InnerHeader />
      <main className="page-main container">{children}</main>
      <SiteFooter />
    </div>
  );
}
