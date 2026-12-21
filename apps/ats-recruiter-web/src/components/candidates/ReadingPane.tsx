'use client';

import { useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Button, cn, Icon, Sheet, SheetContent, SheetDescription, SheetTitle } from '@jobocate/ui';

/** Wide enough to read a resume beside the list. */
const WIDE = '(min-width: 1280px)';

function useWide() {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(WIDE);
      m.addEventListener('change', cb);
      return () => m.removeEventListener('change', cb);
    },
    () => window.matchMedia(WIDE).matches,
    () => true,
  );
}

/** Who is being read beside the list. Rows link with `id="person-<id>"` so focus can go back. */
export function useReading() {
  const wide = useWide();
  const [open, setOpen] = useState<{ id: string; by: 'pointer' | 'key' } | null>(null);
  const last = useRef<string | null>(null);
  const backToRow = () => document.getElementById(`person-${last.current}`)?.focus();
  function close() {
    if (!open) return;
    last.current = open.id;
    setOpen(null);
    // The sheet holds focus until it has gone, so it returns focus itself (onCloseAutoFocus).
    if (wide) backToRow();
  }
  return {
    id: open?.id ?? null,
    by: open?.by,
    wide,
    close,
    backToRow,
    toggle: (id: string, by: 'pointer' | 'key') =>
      open?.id === id && by === 'key' ? close() : setOpen({ id, by }),
    follow: (id: string) => open && wide && setOpen({ id, by: 'key' }),
  };
}

/** Docked beside the list on a wide screen, a sheet otherwise. Moves only for a click. */
export function ReadingPane({
  reading,
  name,
  children,
}: {
  reading: ReturnType<typeof useReading>;
  name?: string;
  children: ReactNode;
}) {
  const { wide, close, backToRow, by } = reading;
  if (wide)
    return name ? (
      <aside
        aria-label={`Preview of ${name}`}
        onKeyDown={(e) => e.key === 'Escape' && close()}
        className={cn(
          'sticky top-0 h-dvh w-[min(440px,40%)] shrink-0 overflow-y-auto overscroll-contain border-l border-border bg-card',
          by === 'pointer' && 'animate-pane-in',
        )}
      >
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close the preview"
          className="absolute right-3 top-3"
          onClick={close}
        >
          <Icon name="x" />
        </Button>
        {children}
      </aside>
    ) : null;
  return (
    <Sheet open={Boolean(name)} onOpenChange={(o) => !o && close()}>
      <SheetContent
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          backToRow();
        }}
      >
        <SheetTitle className="sr-only">{name ?? 'Candidate'}</SheetTitle>
        <SheetDescription className="sr-only">Where they stand, and their resume.</SheetDescription>
        {children}
      </SheetContent>
    </Sheet>
  );
}

export function SelectionBar({
  count,
  hidden,
  onAdd,
  onClear,
}: {
  count: number;
  /** Selected people the current search does not show. */
  hidden: number;
  onAdd: () => void;
  onClear: () => void;
}) {
  if (!count) return null;
  return (
    <div
      role="region"
      aria-label="Selected people"
      className="sticky bottom-4 z-10 mt-auto flex flex-wrap items-center gap-3 self-center rounded-lg bg-foreground py-2 pl-4 pr-2 text-sm text-background shadow-raised"
    >
      <span className="tabular-nums" role="status">
        {count} selected
        {hidden ? `, ${hidden} not in this search` : ''}
      </span>
      <Button variant="outline" onClick={onAdd}>
        Add to a job
      </Button>
      <Button variant="ghost" className="text-background hover:bg-background/10" onClick={onClear}>
        Clear
      </Button>
    </div>
  );
}
