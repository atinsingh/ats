'use client';

import { useEffect, useId, useState } from 'react';
import { Icon, Input, cn } from '@jobocate/ui';

import { jobDetail, type PickableJob } from '../../lib/jobs/pick';

/** Matches drawn at once; more typing narrows them. */
const MAX_ROWS = 20;

type Found = { q: string; jobs: PickableJob[] | null };

/**
 * Finds one job among any number: the newest show first, and typing asks job-service for
 * title, place, team or client. ARIA 1.2 combobox, so focus stays in the box.
 */
export function JobPicker({
  id,
  recent,
  value,
  onPick,
  base,
  noneLabel,
  anyStatus = false,
}: {
  id: string;
  recent: readonly PickableJob[];
  value: { title: string } | null;
  onPick: (job: PickableJob | null) => void;
  /** Same-origin address of job-service. */
  base: string;
  /** Offers "no job" under this name. */
  noneLabel?: string;
  /** Also finds drafts and closed jobs. */
  anyStatus?: boolean;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const [found, setFound] = useState<Found | null>(null);
  const [clients, setClients] = useState<ReadonlyMap<string, string>>(new Map());
  const q = (typed ?? '').trim();

  useEffect(() => {
    if (!q) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const query = new URLSearchParams({ q, limit: String(MAX_ROWS) });
        if (!anyStatus) query.set('status', 'PUBLISHED');
        const res = await fetch(`${base}/api/v1/jobs?${query}`, { signal: abort.signal });
        if (!res.ok) throw new Error(String(res.status));
        setFound({ q, jobs: (await res.json()) as PickableJob[] });
      } catch {
        if (!abort.signal.aborted) setFound({ q, jobs: null });
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [base, q, anyStatus]);

  // Client names are extra: without them a row still has its place and date.
  // shortcut: the first 500 clients, return the client's name with each job past that.
  useEffect(() => {
    if (!open || clients.size) return;
    const abort = new AbortController();
    fetch(`${base}/api/v1/clients?limit=500`, { signal: abort.signal })
      .then(async (r) => (r.ok ? ((await r.json()) as { id: string; name: string }[]) : []))
      .then((rows) => rows.length && setClients(new Map(rows.map((c) => [c.id, c.name]))))
      .catch(() => {});
    return () => abort.abort();
  }, [base, open, clients]);

  const current = q === '' || found?.q === q;
  const failed = q !== '' && current && found?.jobs === null;
  const jobs = q === '' ? recent : current ? (found?.jobs ?? []) : [];
  const options: (PickableJob | null)[] = [...(noneLabel && !q ? [null] : []), ...jobs];
  const optionId = (i: number) => `${listId}-${i}`;

  function close() {
    setOpen(false);
    setTyped(null);
    setActive(0);
  }
  function pick(job: PickableJob | null) {
    onPick(job);
    close();
  }

  return (
    <div className="relative">
      <Input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && options.length ? optionId(active) : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder="Job title, client or city"
        className="pr-10"
        value={typed ?? value?.title ?? noneLabel ?? ''}
        onFocus={(e) => e.currentTarget.select()}
        onClick={() => setOpen(true)}
        onBlur={close}
        onChange={(e) => {
          setTyped(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (!['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(e.key)) return;
          // The form around the picker has its own use for these keys.
          e.stopPropagation();
          if (e.key === 'Escape') return close();
          e.preventDefault();
          if (!open) return setOpen(true);
          if (e.key === 'Enter') {
            const job = options[active];
            if (job !== undefined) pick(job);
          } else if (options.length) {
            const next = active + (e.key === 'ArrowDown' ? 1 : -1) + options.length;
            setActive(next % options.length);
            document.getElementById(optionId(next % options.length))?.scrollIntoView({
              block: 'nearest',
            });
          }
        }}
      />
      <Icon
        name="chevrons-up-down"
        size={16}
        className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"
      />
      <div
        hidden={!open}
        className="absolute inset-x-0 top-full z-50 mt-1 overflow-hidden rounded-lg bg-popover text-popover-foreground shadow-raised"
      >
        <ul id={listId} role="listbox" aria-label="Jobs" className="max-h-72 overflow-y-auto p-1">
          {options.map((job, i) => (
            <li
              key={job?.id ?? 'none'}
              id={optionId(i)}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onMouseMove={() => setActive(i)}
              onClick={() => pick(job)}
              className={cn(
                'flex min-h-target cursor-pointer flex-col justify-center rounded-md px-3 py-1.5 text-sm',
                i === active && 'bg-selected',
              )}
            >
              <span className="truncate font-medium">{job ? job.title : noneLabel}</span>
              {job ? (
                <span className="truncate text-caption text-muted-foreground">
                  {jobDetail(job, clients.get(job.organizationId ?? ''))}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
        <p
          role="status"
          className="border-t border-border px-4 py-2 text-caption text-muted-foreground"
        >
          {failed
            ? 'Jobs could not be searched. Try again.'
            : !current
              ? 'Looking…'
              : q === ''
                ? 'Newest open jobs. Type to search all of them.'
                : jobs.length === 0
                  ? `No job matches “${q}”.`
                  : jobs.length === MAX_ROWS
                    ? `The ${MAX_ROWS} newest matches. Add a word to narrow them.`
                    : `${jobs.length} ${jobs.length === 1 ? 'match' : 'matches'}`}
        </p>
      </div>
    </div>
  );
}
