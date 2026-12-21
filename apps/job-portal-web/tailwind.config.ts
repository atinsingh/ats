import type { Config } from 'tailwindcss';

const NEUTRAL = {
  50: '#FAFAFB',
  100: '#F2F2F3',
  200: '#E9E9EB',
  300: '#878A94',
  400: '#5F636D',
  500: '#5F636D',
  600: '#5F636D',
  700: '#2F3237',
  800: '#24272B',
  900: '#17191C',
};
/** Blush and sienna, the only hue. */
const WARM = {
  50: '#FDF1E9',
  100: '#FBE1D1',
  200: '#FBE1D1',
  300: '#F0B795',
  700: '#7A3A26',
  800: '#5D2A1A',
  900: '#5D2A1A',
};

export default {
  darkMode: ['class'],
  content: ['./src/**/*.{ts,tsx}', '../../packages/ui/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      // The public home page only. Every other screen is Inter.
      fontFamily: { display: ['var(--font-headline)', '"Source Serif 4"', 'ui-serif', 'Georgia', 'serif'] },
      // Nothing goes past medium: hierarchy comes from size.
      fontWeight: { medium: '450', semibold: '500', bold: '500' },
      borderRadius: { md: '12px', lg: '16px', xl: '24px', '2xl': '24px' },
      boxShadow: { sm: '0 0 0 1px rgba(4, 23, 43, 0.05)' },
      colors: {
        border: '#E9E9EB',
        background: '#FFFFFF',
        foreground: '#17191C',
        // The same palette as the recruiter app (packages/ui/src/tokens.ts).
        slate: NEUTRAL,
        emerald: NEUTRAL,
        violet: NEUTRAL,
        sky: NEUTRAL,
        amber: WARM,
        rose: WARM,
        red: WARM,
        jobocate: {
          action: '#17191C',
          actionHover: '#2F3237',
          ink: '#17191C',
          muted: '#5F636D',
          soft: '#F2F2F3',
          line: '#E9E9EB',
          blush: '#FBE1D1',
          sienna: '#5D2A1A',
        },
      },
    },
  },
  plugins: [],
} satisfies Config;
