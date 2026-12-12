import * as React from 'react';

import { cn } from '../../lib/utils';
import { controlClass } from './input';

export type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement>;

/** shadcn/ui Textarea. */
export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, ...props }, ref) => (
    <textarea
      ref={ref}
      className={cn(controlClass, 'flex min-h-[72px] py-2', className)}
      {...props}
    />
  ),
);
Textarea.displayName = 'Textarea';
