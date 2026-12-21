import { control, density, duration, easing, fonts, radius, semanticNames, weight } from './src/tokens.ts';

/**
 * Tailwind preset for every Insyght app. Use it with the stylesheet:
 *
 *   // tailwind.config.ts
 *   import preset from '@jobocate/ui/tailwind-preset';
 *   export default { presets: [preset], content: [...] };
 *
 *   // app/globals.css
 *   @import '@jobocate/ui/styles/tokens.css';
 */
const colors = Object.fromEntries(
  semanticNames.map((name) => [name, `rgb(var(--${name}) / <alpha-value>)`]),
) as Record<(typeof semanticNames)[number], string>;

const preset = {
  darkMode: ['class'] as ['class'],
  content: [] as string[],
  theme: {
    borderRadius: {
      none: '0px',
      sm: `${radius.sm}px`,
      DEFAULT: `${radius.sm}px`,
      md: `${radius.md}px`,
      lg: `${radius.lg}px`,
      xl: `${radius.xl}px`,
      full: '9999px',
    },
    extend: {
      colors,
      fontFamily: {
        sans: [fonts.sans],
        mono: [fonts.mono],
      },
      height: {
        control: `${control.md}px`,
        'control-sm': `${control.sm}px`,
        'control-lg': `${control.lg}px`,
        row: `${density.compact}px`,
        'row-comfortable': `${density.comfortable}px`,
      },
      width: { control: `${control.md}px`, 'control-sm': `${control.sm}px` },
      minHeight: {
        target: `${control.target}px`,
        control: `${control.md}px`,
        'control-sm': `${control.sm}px`,
      },
      minWidth: { target: `${control.target}px` },
      boxShadow: { card: 'var(--shadow-card)', raised: 'var(--shadow-raised)', float: 'var(--shadow-float)' },
      fontWeight: Object.fromEntries(Object.entries(weight).map(([k, v]) => [k, String(v)])),
      transitionDuration: {
        DEFAULT: `${duration.fast}ms`,
        fast: `${duration.fast}ms`,
        base: `${duration.base}ms`,
        slow: `${duration.slow}ms`,
        emphasis: `${duration.emphasis}ms`,
      },
      transitionTimingFunction: {
        DEFAULT: easing.standard,
        standard: easing.standard,
        enter: easing.enter,
        exit: easing.exit,
        spring: easing.spring,
      },
      scale: { press: '0.98' },
      // Overlays arrive from where they came from. Keyboard-driven surfaces stay still.
      keyframes: {
        'menu-in': { from: { opacity: '0', transform: 'scale(0.97)' } },
        'sheet-in': { from: { transform: 'translateX(100%)' } },
        'sheet-out': { to: { transform: 'translateX(100%)' } },
        'fade-in': { from: { opacity: '0' } },
        'fade-out': { to: { opacity: '0' } },
        'pane-in': { from: { opacity: '0', transform: 'translateX(16px)' } },
      },
      animation: {
        'menu-in': `menu-in ${duration.base}ms ${easing.out}`,
        'sheet-in': `sheet-in ${duration.slow}ms ${easing.out}`,
        'sheet-out': `sheet-out ${duration.base}ms ${easing.out} forwards`,
        'fade-in': `fade-in ${duration.base}ms ${easing.out}`,
        'fade-out': `fade-out ${duration.base}ms ${easing.out} forwards`,
        'pane-in': `pane-in ${duration.slow}ms ${easing.out}`,
      },
    },
  },
};

export default preset;
