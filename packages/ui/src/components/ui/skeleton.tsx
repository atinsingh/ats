import { cn } from '../../lib/utils';

/** shadcn/ui Skeleton: holds the space while something loads. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'animate-pulse rounded-md bg-secondary-hover motion-reduce:animate-none',
        className,
      )}
    />
  );
}
