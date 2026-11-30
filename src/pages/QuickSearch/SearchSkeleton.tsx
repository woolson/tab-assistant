import React from 'react';

const widths = [['44%', '76%'], ['58%', '84%'], ['36%', '65%'], ['52%', '78%'], ['40%', '70%']];

export function SearchSkeletonCount({ wide = false }: { wide?: boolean }) {
  return <span className={`quick-search-skeleton-block quick-search-skeleton-count${wide ? ' is-wide' : ''}`} aria-hidden="true" />;
}

/** Decorative rows use the same icon size and text alignment as real results. */
export function SearchResultsSkeleton({ rows = 5 }: { rows?: number }) {
  return <div className="quick-search-skeleton" aria-hidden="true">
    {Array.from({ length: rows }, (_, index) => <div className="quick-search-skeleton-row" key={index}>
      <span className="quick-search-skeleton-block quick-search-skeleton-icon" />
      <span className="quick-search-skeleton-main">
        <span className="quick-search-skeleton-block quick-search-skeleton-title" style={{ width: widths[index % widths.length][0] }} />
        <span className="quick-search-skeleton-block quick-search-skeleton-url" style={{ width: widths[index % widths.length][1] }} />
      </span>
      <span className="quick-search-skeleton-block quick-search-skeleton-type" />
    </div>)}
  </div>;
}
