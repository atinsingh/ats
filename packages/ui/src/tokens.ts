/**
 * Insyght design tokens: the single source of truth for colour, type, space, radius, motion
 * and elevation. `scripts/build-tokens.ts` renders them to `src/styles/tokens.css`, and
 * `tailwind-preset.ts` maps the semantic names onto those CSS variables.
 *
 * Palette: the Insyght brand kit (2026-12): Aubergine #2B1B2E, Coral #E5553B,
 * Apricot #F6A77B, Cream #FBF3E9, Stone #6B5E66. Neutrals are a warm stone scale tinted
 * towards aubergine. Type is DM Sans throughout.
 *
 * Rules (enforced by test/tokens.test.ts):
 * - Aubergine ink (`primary`) is the human decision. Indigo (`agent-*`) marks agent work
 *   only; it stays a cool hue so it never reads as brand coral or danger red.
 * - Coral is the brand accent (focus ring, logo dot). Coral #E5553B is under 4.5:1 on light
 *   surfaces, so text and rings use the deeper coral shade.
 * - Every text/surface pair meets WCAG 2.2 AA in light and dark.
 * - Spacing is a 4pt grid. Radii are 8, 10, 12 and 16 only (plus full).
 * - Motion lasts 200 to 300ms.
 */

export const primitives = {
  'stone-0': '#fefcfa',
  'stone-50': '#faf6f2',
  'stone-100': '#f4eee8',
  'stone-200': '#e7dfd8',
  'stone-300': '#d3c8c2',
  'stone-400': '#ab9da4',
  'stone-500': '#7a6c74',
  'stone-600': '#5e5158',
  'stone-700': '#4a3a4c',
  'stone-800': '#3a2a3d',
  /** Brand kit Aubergine. */
  'aubergine-900': '#2b1b2e',
  'aubergine-950': '#1b111e',
  /** Brand kit Cream. */
  'cream-50': '#fbf3e9',
  /** Brand kit Coral, for marks and large shapes only (3.7:1 on white). */
  'coral-500': '#e5553b',
  'coral-300': '#f58a6c',
  'coral-700': '#b93a24',
  /** Brand kit Apricot. */
  'apricot-300': '#f6a77b',
  /** Citation highlight grounds (IATS-257). */
  'apricot-100': '#fde3d2',
  'apricot-900': '#5b3122',
  'indigo-50': '#eef2ff',
  'indigo-200': '#c7d2fe',
  'indigo-300': '#a5b4fc',
  'indigo-600': '#4f46e5',
  'indigo-800': '#3730a3',
  'indigo-950': '#1e1b4b',
  'green-50': '#f0fdf4',
  'green-400': '#4ade80',
  'green-700': '#15803d',
  'green-800': '#166534',
  'green-925': '#1f3429',
  'amber-50': '#fffbeb',
  'amber-400': '#fbbf24',
  'amber-700': '#b45309',
  'amber-800': '#92400e',
  'amber-925': '#382f1c',
  'red-50': '#fef2f2',
  'red-400': '#f87171',
  'red-700': '#b91c1c',
  'red-925': '#372427',
  'sky-50': '#f0f9ff',
  'sky-400': '#38bdf8',
  'sky-700': '#0369a1',
  'sky-925': '#1c2f3a',
} as const;

export type Primitive = keyof typeof primitives;

export const semanticNames = [
  'background',
  'foreground',
  'card',
  'card-foreground',
  'popover',
  'popover-foreground',
  'muted',
  'muted-foreground',
  'border',
  'input',
  'ring',
  'primary',
  'primary-foreground',
  'primary-hover',
  'secondary',
  'secondary-foreground',
  'secondary-hover',
  'accent',
  'accent-foreground',
  'destructive',
  'destructive-foreground',
  'agent',
  'agent-soft',
  'agent-foreground',
  'agent-border',
  'success',
  'success-soft',
  'warning',
  'warning-soft',
  'danger',
  'danger-soft',
  'info',
  'info-soft',
  'brand',
  'brand-foreground',
  /** IATS-257: brand accent for text and indicators (AA on surfaces), cited-passage ground, selected row. */
  'accent-ink',
  'highlight',
  'selected',
] as const;

export type SemanticName = (typeof semanticNames)[number];
export type Theme = Record<SemanticName, Primitive>;

export const light: Theme = {
  background: 'stone-100',
  foreground: 'aubergine-900',
  card: 'stone-0',
  'card-foreground': 'aubergine-900',
  popover: 'stone-0',
  'popover-foreground': 'aubergine-900',
  muted: 'stone-50',
  'muted-foreground': 'stone-600',
  border: 'stone-200',
  input: 'stone-500',
  ring: 'coral-700',
  primary: 'aubergine-900',
  'primary-foreground': 'cream-50',
  'primary-hover': 'stone-700',
  secondary: 'stone-100',
  'secondary-foreground': 'aubergine-900',
  'secondary-hover': 'stone-200',
  accent: 'stone-100',
  'accent-foreground': 'aubergine-900',
  destructive: 'red-700',
  'destructive-foreground': 'stone-0',
  agent: 'indigo-600',
  'agent-soft': 'indigo-50',
  'agent-foreground': 'indigo-800',
  'agent-border': 'indigo-200',
  // 800 shades keep status text at AA on the cream page background as well as on cards.
  success: 'green-800',
  'success-soft': 'green-50',
  warning: 'amber-800',
  'warning-soft': 'amber-50',
  danger: 'red-700',
  'danger-soft': 'red-50',
  info: 'sky-700',
  'info-soft': 'sky-50',
  brand: 'aubergine-900',
  'brand-foreground': 'cream-50',
  'accent-ink': 'coral-700',
  highlight: 'apricot-100',
  selected: 'stone-200',
};

export const dark: Theme = {
  background: 'aubergine-950',
  foreground: 'cream-50',
  card: 'aubergine-900',
  'card-foreground': 'cream-50',
  popover: 'aubergine-900',
  'popover-foreground': 'cream-50',
  muted: 'stone-800',
  'muted-foreground': 'stone-400',
  border: 'stone-800',
  // stone-500 measured 3.25:1 on the dark card: a pass with little margin (outside review, packet 3).
  input: 'stone-400',
  ring: 'coral-300',
  primary: 'cream-50',
  'primary-foreground': 'aubergine-900',
  'primary-hover': 'stone-300',
  secondary: 'stone-800',
  'secondary-foreground': 'cream-50',
  'secondary-hover': 'stone-700',
  accent: 'stone-800',
  'accent-foreground': 'cream-50',
  destructive: 'red-400',
  'destructive-foreground': 'aubergine-950',
  agent: 'indigo-300',
  'agent-soft': 'indigo-950',
  'agent-foreground': 'indigo-200',
  'agent-border': 'indigo-800',
  success: 'green-400',
  'success-soft': 'green-925',
  warning: 'amber-400',
  'warning-soft': 'amber-925',
  danger: 'red-400',
  'danger-soft': 'red-925',
  info: 'sky-400',
  'info-soft': 'sky-925',
  brand: 'cream-50',
  'brand-foreground': 'aubergine-900',
  'accent-ink': 'coral-300',
  highlight: 'apricot-900',
  selected: 'stone-800',
};

/** Text pairs that must reach 4.5:1: [text, surface]. */
export const textPairs: ReadonlyArray<readonly [SemanticName, SemanticName]> = [
  ['foreground', 'background'],
  ['foreground', 'card'],
  ['foreground', 'muted'],
  ['card-foreground', 'card'],
  ['popover-foreground', 'popover'],
  ['muted-foreground', 'background'],
  ['muted-foreground', 'card'],
  ['muted-foreground', 'muted'],
  ['primary-foreground', 'primary'],
  ['primary-foreground', 'primary-hover'],
  ['secondary-foreground', 'secondary'],
  ['secondary-foreground', 'secondary-hover'],
  ['accent-foreground', 'accent'],
  ['destructive-foreground', 'destructive'],
  ['agent', 'card'],
  ['agent-foreground', 'agent-soft'],
  ['success', 'card'],
  ['success', 'background'],
  ['warning', 'background'],
  ['danger', 'background'],
  ['success', 'success-soft'],
  ['warning', 'card'],
  ['warning', 'warning-soft'],
  ['danger', 'card'],
  ['danger', 'danger-soft'],
  ['info', 'card'],
  ['info', 'info-soft'],
  ['brand-foreground', 'brand'],
  // IATS-257: cited passages and selected rows keep body text readable; accent text on surfaces.
  ['foreground', 'highlight'],
  ['foreground', 'selected'],
  ['muted-foreground', 'selected'],
  ['accent-ink', 'card'],
  ['accent-ink', 'background'],
];

/** Non-text pairs (control edges, focus ring) that must reach 3:1. */
export const uiPairs: ReadonlyArray<readonly [SemanticName, SemanticName]> = [
  ['input', 'card'],
  ['input', 'background'],
  ['ring', 'card'],
  ['ring', 'background'],
];

/** 4pt spacing grid, in px. Tailwind's numeric scale stays available; these are named steps. */
export const space = {
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
  10: 40,
  12: 48,
  16: 64,
} as const;

/** The only radii, in px. */
export const radius = { sm: 8, md: 10, lg: 12, xl: 16 } as const;

/** Control heights, in px. Every target is at least 44px. */
export const control = { sm: 36, md: 44, lg: 48, target: 44 } as const;

/**
 * Motion durations, in ms (IATS-257). Motion reports the result of an action; it never decorates.
 *   fast     control feedback (press, toggle, focus) .......... 90-130
 *   base     menus, row changes, status chips ................. 150-200
 *   slow     drawers, panes, layout changes ................... 200-260
 *   emphasis how long a cited passage stays highlighted ........ then fades
 * Reduced motion collapses all of them (see tokens.css).
 */
export const duration = { fast: 110, base: 170, slow: 230, emphasis: 1600 } as const;

export const easing = {
  standard: 'cubic-bezier(0.2, 0, 0, 1)',
  /** Things arriving: decelerate. */
  enter: 'cubic-bezier(0, 0, 0.2, 1)',
  /** Things leaving: accelerate. */
  exit: 'cubic-bezier(0.4, 0, 1, 1)',
  spring: 'cubic-bezier(0.34, 1.36, 0.64, 1)',
} as const;

/** List row heights, in px: compact is the default, comfortable is the density option. */
export const density = { compact: 40, comfortable: 48 } as const;

export const fonts = {
  sans: 'var(--font-dm-sans), "DM Sans", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
  /** Brand kit: DM Sans Bold for headings. Same family as body, heavier weight. */
  display: 'var(--font-dm-sans), "DM Sans", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
  mono: 'var(--font-jetbrains-mono), "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
} as const;

/** Type scale: [size px, line-height px, weight, letter-spacing em, family]. */
export const typeScale = {
  display: [40, 44, 700, -0.03, 'display'],
  metric: [40, 44, 600, -0.02, 'display'],
  'section-title': [22, 28, 700, -0.015, 'display'],
  title: [20, 28, 600, -0.012, 'sans'],
  heading: [16, 24, 600, -0.006, 'sans'],
  subheading: [14, 20, 600, 0, 'sans'],
  body: [14, 20, 400, 0, 'sans'],
  small: [13, 20, 400, 0, 'sans'],
  caption: [12, 16, 400, 0, 'sans'],
  label: [12, 16, 600, 0.02, 'sans'],
} as const satisfies Record<
  string,
  readonly [number, number, 400 | 500 | 600 | 700, number, keyof typeof fonts]
>;

export const shadows = {
  light: {
    card: '0 1px 2px rgba(43, 27, 46, 0.05), 0 0 0 1px rgba(43, 27, 46, 0.06)',
    raised:
      '0 1px 2px rgba(43, 27, 46, 0.04), 0 8px 24px -8px rgba(43, 27, 46, 0.16), 0 0 0 1px rgba(43, 27, 46, 0.06)',
  },
  dark: {
    card: '0 0 0 1px #3a2a3d',
    raised: '0 0 0 1px #3a2a3d, 0 16px 40px -16px rgba(0, 0, 0, 0.56)',
  },
} as const;

/** "#rrggbb" to "r g b" channels, so Tailwind can apply opacity modifiers. */
export function channels(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

/** WCAG 2.x relative luminance of "#rrggbb". */
export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Render every token as CSS custom properties. */
export function renderCss(): string {
  const themeBlock = (t: Theme) =>
    semanticNames.map((name) => `  --${name}: ${channels(primitives[t[name]])};`).join('\n');
  const lines = [
    '/* Insyght design tokens. Generated from src/tokens.ts by scripts/build-tokens.ts; do not edit. */',
    ':root {',
    themeBlock(light),
    `  --shadow-card: ${shadows.light.card};`,
    `  --shadow-raised: ${shadows.light.raised};`,
    '  color-scheme: light;',
    '}',
    '.dark {',
    themeBlock(dark),
    `  --shadow-card: ${shadows.dark.card};`,
    `  --shadow-raised: ${shadows.dark.raised};`,
    '  color-scheme: dark;',
    '}',
    ':root {',
    ...Object.entries(space).map(([k, v]) => `  --space-${k}: ${v}px;`),
    ...Object.entries(radius).map(([k, v]) => `  --radius-${k}: ${v}px;`),
    ...Object.entries(control).map(([k, v]) => `  --control-${k}: ${v}px;`),
    ...Object.entries(duration).map(([k, v]) => `  --duration-${k}: ${v}ms;`),
    ...Object.entries(easing).map(([k, v]) => `  --ease-${k}: ${v};`),
    ...Object.entries(fonts).map(([k, v]) => `  --font-family-${k}: ${v};`),
    '  font-synthesis: none;',
    '}',
    ...Object.entries(typeScale).map(
      ([name, [size, lh, weight, tracking, family]]) =>
        `.text-${name} { font-family: var(--font-family-${family}); font-size: ${size}px; line-height: ${lh}px; font-weight: ${weight}; letter-spacing: ${tracking}em; }`,
    ),
    '.text-metric { font-variant-numeric: lining-nums tabular-nums; }',
    '/* Brand kit: headings in DM Sans Bold. Figures set in the display face stay semibold. */',
    '.font-display { font-weight: 700; letter-spacing: -0.015em; }',
    '.font-display.tabular-nums { font-weight: 600; }',
    '@media (prefers-reduced-motion: reduce) {',
    '  *, *::before, *::after { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; }',
    '}',
    '',
  ];
  return lines.join('\n');
}
