import * as React from 'react';

import { cn } from '../../lib/utils';

/** Shared look for text-like controls (Input, Textarea, SelectTrigger). */
export const controlClass =
  'w-full rounded-md border border-input bg-card px-3 text-sm text-foreground ring-offset-background transition-colors duration-fast placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-danger';

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

/** shadcn/ui Input. */
export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, ...props }, ref) => (
    <input
      type={type}
      ref={ref}
      className={cn(
        controlClass,
        'flex h-control file:mr-3 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground',
        type === 'file' && 'h-auto py-2',
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = 'Input';
