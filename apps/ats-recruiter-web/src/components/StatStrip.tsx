import type { ReactNode } from 'react';

/** The page's figures on one quiet strip: numbers to read, not a row of boxes. */
export function StatStrip({ children }: { children: ReactNode }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-xl bg-secondary px-6 py-5 lg:grid-cols-4">
      {children}
    </dl>
  );
}

export function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="flex flex-col">
      <dt className="text-small text-muted-foreground">{label}</dt>
      <dd className="order-first text-metric">{value}</dd>
      {note ? <dd className="text-caption text-muted-foreground">{note}</dd> : null}
    </div>
  );
}
