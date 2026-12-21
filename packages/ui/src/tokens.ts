/**
 * Insyght design tokens: the single source of truth for colour, type, space, radius, motion
 * and elevation. `scripts/build-tokens.ts` renders them to `src/styles/tokens.css`, and
 * `tailwind-preset.ts` maps the semantic names onto those CSS variables.
 *
 * Style (2026-12, owner's "Steep" reference): white paper, near-black ink for
 * every action, quiet greys, and one warm pair, blush and sienna, for the thing to look at.
 * Screens are working tools, so one sans (Inter) does everything and page titles stay at 24px.
 * The reference's serif is for the public home page only, which sets it itself.
 *
 * Rules (enforced by test/tokens.test.ts):
 * - Ink (`primary`) is the human decision. Agent work is slate, never ink.
 * - The only hue is blush and sienna. No blue, green, purple or yellow.
 * - Every text/surface pair meets WCAG 2.2 AA in light and dark. The reference's link grey
 *   (#777b86) misses that on white, so text uses slate-600.
 * - Spacing is a 4pt grid. Radii are 8, 12, 16 and 24 only (plus full).
 * - Weights stop at 500, and no type role is larger than 24px.
 */

export const primitives = {
  paper: '#ffffff',
  'fog-50': '#fafafb',
  'mist-100': '#f2f2f3',
  'mist-200': '#e9e9eb',
  'mist-300': '#dedee1',
  'slate-400': '#a3a6af',
  'slate-450': '#878a94',
  'slate-600': '#5f636d',
  'ink-700': '#2f3237',
  'ink-800': '#24272b',
  'ink-900': '#17191c',
  'ink-950': '#0e0f11',
  'blush-50': '#fdf1e9',
  'blush-100': '#fbe1d1',
  'blush-300': '#f0b795',
  'sienna-700': '#7a3a26',
  'sienna-800': '#5d2a1a',
  'sienna-950': '#33180f',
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
  background: 'paper',
  foreground: 'ink-900',
  card: 'paper',
  'card-foreground': 'ink-900',
  popover: 'paper',
  'popover-foreground': 'ink-900',
  muted: 'fog-50',
  'muted-foreground': 'slate-600',
  border: 'mist-200',
  input: 'slate-450',
  ring: 'ink-900',
  primary: 'ink-900',
  'primary-foreground': 'paper',
  'primary-hover': 'ink-700',
  secondary: 'mist-100',
  'secondary-foreground': 'ink-900',
  'secondary-hover': 'mist-300',
  accent: 'mist-100',
  'accent-foreground': 'ink-900',
  destructive: 'sienna-800',
  'destructive-foreground': 'paper',
  agent: 'slate-600',
  'agent-soft': 'mist-200',
  'agent-foreground': 'ink-700',
  'agent-border': 'mist-300',
  success: 'ink-800',
  'success-soft': 'mist-200',
  warning: 'sienna-700',
  'warning-soft': 'blush-50',
  danger: 'sienna-800',
  'danger-soft': 'blush-100',
  info: 'slate-600',
  'info-soft': 'mist-200',
  brand: 'ink-900',
  'brand-foreground': 'paper',
  'accent-ink': 'ink-900',
  highlight: 'blush-100',
  selected: 'mist-100',
};

export const dark: Theme = {
  background: 'ink-950',
  foreground: 'fog-50',
  card: 'ink-900',
  'card-foreground': 'fog-50',
  popover: 'ink-900',
  'popover-foreground': 'fog-50',
  muted: 'ink-800',
  'muted-foreground': 'slate-400',
  border: 'ink-700',
  input: 'slate-400',
  ring: 'fog-50',
  primary: 'fog-50',
  'primary-foreground': 'ink-950',
  'primary-hover': 'mist-300',
  secondary: 'ink-800',
  'secondary-foreground': 'fog-50',
  'secondary-hover': 'ink-700',
  accent: 'ink-800',
  'accent-foreground': 'fog-50',
  destructive: 'blush-300',
  'destructive-foreground': 'ink-950',
  agent: 'slate-400',
  'agent-soft': 'ink-800',
  'agent-foreground': 'mist-200',
  'agent-border': 'ink-700',
  success: 'mist-200',
  'success-soft': 'ink-800',
  warning: 'blush-100',
  'warning-soft': 'sienna-950',
  danger: 'blush-300',
  'danger-soft': 'sienna-950',
  info: 'slate-400',
  'info-soft': 'ink-800',
  brand: 'fog-50',
  'brand-foreground': 'ink-900',
  'accent-ink': 'fog-50',
  highlight: 'sienna-800',
  selected: 'ink-700',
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
  ['muted-foreground', 'secondary'],
  ['warning', 'secondary'],
  ['danger', 'secondary'],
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
export const radius = { sm: 8, md: 12, lg: 16, xl: 24 } as const;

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
  /** Menus, sheets and panes: fast off the mark, long settle. */
  out: 'cubic-bezier(0.23, 1, 0.32, 1)',
  /** Things arriving: decelerate. */
  enter: 'cubic-bezier(0, 0, 0.2, 1)',
  /** Things leaving: accelerate. */
  exit: 'cubic-bezier(0.4, 0, 1, 1)',
  spring: 'cubic-bezier(0.34, 1.36, 0.64, 1)',
} as const;

/** List row heights, in px: compact is the default, comfortable is the density option. */
export const density = { compact: 40, comfortable: 48 } as const;

export const fonts = {
  sans: 'var(--font-ui), Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
  mono: 'var(--font-jetbrains-mono), "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
} as const;

/** Half steps between regular and medium, so hierarchy never needs bold. */
export const weight = { regular: 400, medium: 450, semibold: 500, bold: 500 } as const;

/** Type scale: [size px, line-height px, weight, letter-spacing em, family]. */
export const typeScale = {
  display: [24, 32, 500, -0.017, 'sans'],
  metric: [24, 32, 450, -0.012, 'sans'],
  'section-title': [18, 26, 500, -0.01, 'sans'],
  title: [20, 28, 450, -0.009, 'sans'],
  heading: [16, 24, 500, -0.005, 'sans'],
  subheading: [15, 20, 500, 0, 'sans'],
  body: [15, 22, 400, 0, 'sans'],
  small: [14, 20, 400, 0, 'sans'],
  caption: [13, 18, 400, 0, 'sans'],
  label: [13, 18, 450, 0, 'sans'],
} as const satisfies Record<
  string,
  readonly [number, number, 400 | 450 | 500, number, keyof typeof fonts]
>;

export const shadows = {
  light: {
    card: '0 0 0 1px rgba(4, 23, 43, 0.08)',
    /** Menus, dialogs and sheets. */
    raised: '0 0 0 1px rgba(0, 0, 0, 0.05), 0 8px 40px rgba(0, 0, 0, 0.1)',
    /** The one product surface a page floats above its paper. */
    float:
      '0 0 0 1px rgba(4, 23, 43, 0.05), 0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
  },
  dark: {
    card: '0 0 0 1px #2f3237',
    raised: '0 0 0 1px #2f3237, 0 16px 40px -16px rgba(0, 0, 0, 0.56)',
    float: '0 0 0 1px #2f3237, 0 16px 40px -16px rgba(0, 0, 0, 0.56)',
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
    `  --shadow-float: ${shadows.light.float};`,
    '  color-scheme: light;',
    '}',
    '.dark {',
    themeBlock(dark),
    `  --shadow-card: ${shadows.dark.card};`,
    `  --shadow-raised: ${shadows.dark.raised};`,
    `  --shadow-float: ${shadows.dark.float};`,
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
    '/* A mist block. Quiet fills inside it turn to paper, so chips and picked rows still show. */',
    ':root { --surface: var(--secondary); }',
    '.surface { background-color: rgb(var(--card)); box-shadow: var(--shadow-card); }',
    '.surface:where(:not(:has(table))) { background-color: rgb(var(--surface)); box-shadow: none; --muted: var(--card); --accent: var(--card); --selected: var(--card); --border: var(--secondary-hover); }',
    '/* Entrance, seen once: measured on the style reference (600ms, 80ms between words). */',
    '@keyframes rise { from { opacity: 0; transform: translateY(var(--rise, 100%)); } }',
    '.rise { display: inline-block; animation: rise 600ms var(--ease-out) backwards; animation-delay: calc(var(--i, 0) * 80ms); }',
    '@media (prefers-reduced-motion: reduce) { .rise { animation: none; } }',
    '@media (prefers-reduced-motion: reduce) {',
    '  *, *::before, *::after { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; }',
    '}',
    '',
  ];
  return lines.join('\n');
}
