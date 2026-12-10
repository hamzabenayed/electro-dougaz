'use client';

import { useRef, type ReactNode } from 'react';
import { AdminIcon } from './admin-icon';

/** One GET form shares the search term and filters without separate query state. */
export function CatalogControls({
  action,
  query,
  activeCount,
  invalid = false,
  children
}: {
  action: string;
  query: string;
  activeCount: number;
  invalid?: boolean;
  children: ReactNode;
}) {
  const filters = useRef<HTMLDetailsElement>(null);
  const toggle = useRef<HTMLElement>(null);
  function closeFilters() {
    if (filters.current) filters.current.open = false;
    toggle.current?.focus();
  }

  return (
    <form
      action={action}
      method="get"
      className="catalog-controls"
      role="search"
      aria-label="Rechercher dans le catalogue"
      onInvalid={() => {
        if (filters.current) filters.current.open = true;
      }}
    >
      <details
        className="catalog-filter-disclosure"
        ref={filters}
        open={invalid || undefined}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && filters.current?.open) {
            event.preventDefault();
            closeFilters();
          }
        }}
      >
        <summary
          ref={toggle}
          className="catalog-filter-toggle"
          aria-label={`Filtres${activeCount ? `, ${activeCount} actifs` : ''}`}
        >
          <svg
            aria-hidden="true"
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <path d="M3 7h10m4 0h4M3 17h4m4 0h10" />
            <circle cx="15" cy="7" r="2" />
            <circle cx="9" cy="17" r="2" />
          </svg>
          <span className="catalog-filter-label">Filtres</span>
          {activeCount > 0 && (
            <span className="catalog-filter-count" aria-hidden="true">
              {activeCount}
            </span>
          )}
        </summary>
        <div className="catalog-filter-panel" role="group" aria-label="Filtres du catalogue">
          <div className="catalog-filter-heading">
            <h2>Affiner les résultats</h2>
            <button type="button" onClick={closeFilters} aria-label="Fermer les filtres">
              <AdminIcon name="close" />
            </button>
          </div>
          <div className="catalog-filter-fields">{children}</div>
        </div>
      </details>
      <label className="catalog-search-field">
        <AdminIcon name="search" />
        <span className="sr-only">Recherche dans le catalogue</span>
        <input
          type="search"
          name="q"
          defaultValue={query}
          maxLength={100}
          placeholder="Rechercher un produit…"
          enterKeyHint="search"
        />
      </label>
      <button
        className="catalog-search-submit"
        type="submit"
        aria-label="Rechercher dans ces produits"
      >
        <AdminIcon name="arrow" />
      </button>
    </form>
  );
}
