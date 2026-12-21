'use client';

import { useId } from 'react';
import { cn, Input } from '@jobocate/ui';

import { quickDates } from '../../lib/steps/steps';

/** One tap for the usual dates, or any day from the calendar. */
export function DatePick({
  today,
  value,
  onChange,
  label,
  disabled = false,
}: {
  today: string;
  value: string;
  onChange: (day: string) => void;
  label: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-2">
      {quickDates(today).map((q) => (
        <button
          key={q.label}
          type="button"
          disabled={disabled}
          aria-pressed={value === q.day}
          onClick={() => onChange(q.day)}
          className={cn(
            'min-h-target rounded-full border px-4 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60',
            value === q.day
              ? 'border-foreground bg-foreground text-background'
              : 'border-border hover:border-foreground',
          )}
        >
          {q.label}
        </button>
      ))}
      <label htmlFor={id} className="sr-only">
        {label}: another day
      </label>
      <Input
        id={id}
        type="date"
        className="w-auto"
        min={today}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
