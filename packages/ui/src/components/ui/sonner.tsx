'use client';

import { Toaster as Sonner } from 'sonner';

export { toast } from 'sonner';

/** shadcn/ui Sonner, themed by the tokens. Render once, in the root layout. */
export function Toaster() {
  return (
    <Sonner
      position="bottom-right"
      toastOptions={{
        style: {
          background: 'rgb(var(--foreground))',
          color: 'rgb(var(--background))',
          border: 'none',
          borderRadius: 'var(--radius-lg)',
          fontFamily: 'var(--font-family-sans)',
          fontSize: 14,
        },
        actionButtonStyle: {
          background: 'rgb(var(--background))',
          color: 'rgb(var(--foreground))',
          fontWeight: 600,
        },
      }}
    />
  );
}
