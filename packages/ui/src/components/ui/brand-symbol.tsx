/**
 * The Insyght symbol from the brand kit: two people side by side, standing for the match
 * Insyght makes. Geometry is fixed by the kit (100 x 100 grid, tile radius 28); only the
 * colourway changes. Kit rule: below 24px tall, use the symbol without the wordmark.
 *
 * - `light`: aubergine tile, coral and apricot people (for light surfaces).
 * - `dark`:  coral tile, cream and aubergine people (for aubergine surfaces).
 */
export type BrandSymbolTone = 'light' | 'dark';

const colourways: Record<BrandSymbolTone, { tile: string; left: string; right: string }> = {
  light: { tile: '#2B1B2E', left: '#E5553B', right: '#F6A77B' },
  dark: { tile: '#E5553B', left: '#FBF3E9', right: '#2B1B2E' },
};

export type BrandSymbolProps = {
  tone?: BrandSymbolTone;
  className?: string;
  /** Accessible name. Leave empty when the symbol sits beside the product name. */
  title?: string;
};

export function BrandSymbol({ tone = 'light', className, title }: BrandSymbolProps) {
  const c = colourways[tone];
  return (
    <svg
      viewBox="0 0 100 100"
      className={className}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      <rect width="100" height="100" rx="28" fill={c.tile} />
      <g transform="translate(0 -5)">
        <circle cx="38" cy="30" r="10" fill={c.left} />
        <rect x="27" y="44" width="22" height="36" rx="11" fill={c.left} />
        <circle cx="62" cy="30" r="10" fill={c.right} />
        <rect x="51" y="44" width="22" height="36" rx="11" fill={c.right} />
      </g>
    </svg>
  );
}
