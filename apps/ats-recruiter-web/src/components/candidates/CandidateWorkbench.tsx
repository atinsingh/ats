'use client';

import Link from 'next/link';
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Button, cn, DataTable, Icon, Input, SimpleSelect, type ColumnDef } from '@jobocate/ui';

import { sameNameOthers } from '../../lib/candidates/search';
import {
  buildPeople,
  orderText,
  parseQuery,
  searchPeople,
  type Hit,
  type Person,
} from '../../lib/candidates/workbench';
import { STAGES } from '../../lib/pipeline/summary';
import type { Ranking } from '../../lib/vault/vault';
import type { PickableJob } from '../../lib/jobs/pick';
import { AddToJobDialog } from './AddToJobDialog';
import { CandidatePreview } from './CandidatePreview';
import { ReadingPane, SelectionBar, useReading } from './ReadingPane';

/** The most people candidate-service returns for one resume search. */
const RESUME_LIMIT = 50;

type Found = {
  key: string;
  terms: Map<string, Set<string>>;
  /** People the search found who were not on the page yet. */
  extra: Person[];
  capped: boolean;
  failed: boolean;
};

async function json<T>(url: string, signal: AbortSignal, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    signal,
    ...(body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : {}),
  });
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as T;
}

type Listed = Parameters<typeof buildPeople>[0];
type Summaries = Parameters<typeof buildPeople>[1];

/**
 * Searches the whole firm a moment after typing stops: which of the words each resume has, and
 * whose name, email, headline or city has them. `known` are the people already on the page.
 */
function useFirmSearch(
  base: string,
  terms: string[],
  not: string[],
  named: string,
  known: ReadonlySet<string>,
  ordersKnown: boolean,
): Found | null {
  const key = terms.length + not.length ? JSON.stringify([terms, not, named]) : '';
  const [found, setFound] = useState<Found | null>(null);
  useEffect(() => {
    if (!key) return;
    const [required, leaveOut, who] = JSON.parse(key) as [string[], string[], string];
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const [{ results }, byName] = await Promise.all([
          json<Ranking>(
            `${base}/api/v1/fit/rank`,
            abort.signal,
            // With only NOT words there is nothing to rank, so find who has them instead.
            required.length
              ? { required, niceToHave: [], exclude: leaveOut, minYears: null }
              : { required: leaveOut, niceToHave: [], minYears: null },
          ),
          who
            ? json<Listed>(
                `${base}/api/v1/candidates?limit=50&q=${encodeURIComponent(who)}`,
                abort.signal,
              )
            : [],
        ]);
        // NOT also goes by the resumes of people matched on name or headline.
        const checked =
          required.length && leaveOut.length
            ? await json<Ranking['results']>(`${base}/api/v1/fit/candidates`, abort.signal, {
                candidateIds: [...new Set([...byName.map((p) => p.id), ...known])].slice(0, 500),
                requirements: { required: leaveOut, niceToHave: [], minYears: null },
              })
            : [];
        const ids = results.map((r) => r.candidateProfileId).filter((id) => !known.has(id));
        const listed = new Map(byName.filter((p) => !known.has(p.id)).map((p) => [p.id, p]));
        const unread = ids.filter((id) => !listed.has(id));
        if (unread.length) {
          const rows = await json<Listed>(
            `${base}/api/v1/candidates?ids=${unread.join(',')}`,
            abort.signal,
          );
          rows.forEach((p) => listed.set(p.id, p));
        }
        // City and resume state are extra: without them the row still says who it is.
        const summaries = listed.size
          ? await json<Summaries>(`${base}/api/v1/candidates/summaries`, abort.signal, {
              ids: [...listed.keys()],
            }).catch(() => null)
          : null;
        const terms = new Map<string, Set<string>>();
        for (const r of [...results, ...checked]) {
          const words = terms.get(r.candidateProfileId) ?? new Set<string>();
          r.matched.forEach((m) => words.add(m.skill.toLowerCase()));
          terms.set(r.candidateProfileId, words);
        }
        setFound({
          key,
          terms,
          // Everyone in play is on the page already, so these people are on no open order.
          extra: buildPeople([...listed.values()], summaries, ordersKnown ? [] : null, new Map()),
          capped: results.length >= RESUME_LIMIT,
          failed: false,
        });
      } catch {
        if (!abort.signal.aborted)
          setFound({ key, terms: new Map(), extra: [], capped: false, failed: true });
      }
    }, 220);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [base, key, known, ordersKnown]);
  return found?.key === key ? found : null;
}

const RESUME_TEXT: Record<NonNullable<Person['resume']>, string> = {
  read: 'Read',
  reading: 'Being read',
  unreadable: 'Could not be read',
  none: 'None on file',
};

const bestStage = (p: Person) =>
  Math.max(-1, ...(p.orders ?? []).map((o) => STAGES.indexOf(o.stage)));

const COLUMNS: ColumnDef<Hit>[] = [
  {
    id: 'name',
    header: 'Person',
    accessorFn: (h) => h.person.fullName,
    cell: ({ row: { original: h } }) => (
      <span className="flex min-w-0 flex-col">
        <Link
          id={`person-${h.person.id}`}
          data-row-link
          href={`/recruiter/candidates/${encodeURIComponent(h.person.id)}`}
          prefetch={false}
          className="truncate rounded-sm font-semibold underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {h.person.fullName}
        </Link>
        {h.why === 'resume' || h.why === 'spelling' ? (
          <span className="text-caption text-muted-foreground">
            {h.why === 'resume' ? 'Found in the resume' : 'Close spelling'}
          </span>
        ) : null}
        <span className="truncate text-caption text-muted-foreground md:hidden">
          {h.person.headline}
        </span>
      </span>
    ),
  },
  {
    id: 'headline',
    header: 'Headline',
    accessorFn: (h) => h.person.headline ?? '',
    meta: { className: 'hidden md:table-cell' },
    cell: ({ row: { original: h } }) => <span className="block truncate">{h.person.headline}</span>,
  },
  {
    id: 'orders',
    header: 'Open orders',
    accessorFn: (h) => bestStage(h.person),
    meta: { className: 'hidden sm:table-cell' },
    cell: ({ row: { original: h } }) => {
      const orders = h.person.orders;
      if (orders === null) return <span className="text-muted-foreground">Not loaded</span>;
      if (!orders.length) return <span className="text-muted-foreground">None</span>;
      return (
        <span className="block truncate">
          {orderText(orders[0]!)}
          {orders.length > 1 ? (
            <span className="text-muted-foreground"> and {orders.length - 1} more</span>
          ) : null}
        </span>
      );
    },
  },
  {
    id: 'city',
    header: 'City',
    accessorFn: (h) => h.person.city ?? '',
    meta: { className: 'hidden lg:table-cell' },
    cell: ({ row: { original: h } }) => h.person.city,
  },
  {
    id: 'resume',
    header: 'Resume',
    accessorFn: (h) => h.person.resume ?? '',
    meta: { className: 'hidden lg:table-cell' },
    cell: ({ row: { original: h } }) => (
      <span
        className={cn(
          h.person.resume === 'unreadable' ? 'font-semibold text-warning' : 'text-muted-foreground',
        )}
      >
        {h.person.resume ? RESUME_TEXT[h.person.resume] : 'Not known'}
      </span>
    ),
  },
];

type Show = 'all' | 'on' | 'off' | 'same';

/**
 * Candidates: one search box, a list you can work from the keyboard, and the resume read beside
 * it. Suggests and shows; only the recruiter adds anyone to a job.
 */
export function CandidateWorkbench({
  people: loaded,
  total,
  jobs,
  candidateBase,
  applicationBase,
  jobBase,
}: {
  /** The newest people and everyone in play; searching finds the rest. */
  people: Person[];
  total: number | null;
  jobs: PickableJob[];
  candidateBase: string;
  applicationBase: string;
  jobBase: string;
}) {
  const [query, setQuery] = useState('');
  const [show, setShow] = useState<Show>('all');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState<Person[] | null>(null);

  const q = useDeferredValue(query);
  const { terms, not, named } = useMemo(() => {
    const parsed = parseQuery(q);
    return {
      terms: [...new Set(parsed.groups.flat())],
      not: [...new Set(parsed.not)],
      // With OR there is no single name to look up.
      named: parsed.groups.every((g) => g.length === 1) ? parsed.groups.flat().join(' ') : '',
    };
  }, [q]);
  const known = useMemo(() => new Set(loaded.map((p) => p.id)), [loaded]);
  const ordersKnown = loaded.some((p) => p.orders !== null);
  const found = useFirmSearch(candidateBase, terms, not, named, known, ordersKnown);
  // People found by an earlier search stay selectable after the words change.
  const [met, setMet] = useState<ReadonlyMap<string, Person>>(new Map());
  useEffect(() => {
    if (found?.extra.length)
      setMet((m) => new Map([...m, ...found.extra.map((p) => [p.id, p] as const)]));
  }, [found]);
  const people = useMemo(
    () => [
      ...loaded,
      ...new Map([...met, ...(found?.extra ?? []).map((p) => [p.id, p] as const)]).values(),
    ],
    [loaded, met, found],
  );
  const searching = terms.length + not.length > 0 && !found;
  const same = useMemo(() => sameNameOthers(people), [people]);
  const hits = useMemo(
    () =>
      searchPeople(terms.length + not.length ? people : loaded, q, found?.terms).filter(
        ({ person: p }) =>
          show === 'on'
            ? p.orders?.length
            : show === 'off'
              ? p.orders?.length === 0
              : show === 'same'
                ? same.has(p.id)
                : true,
      ),
    [people, loaded, terms, not, q, found, show, same],
  );

  const reading = useReading();
  const person = reading.id ? (people.find((p) => p.id === reading.id) ?? null) : null;
  const chosen = people.filter((p) => selected.has(p.id));
  const shownIds = new Set(hits.map((h) => h.person.id));
  const hiddenChosen = chosen.filter((p) => !shownIds.has(p.id)).length;

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col gap-4 px-4 py-5 sm:px-6">
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-0 flex-1 basis-72">
              <Icon
                name="search"
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                aria-label="Search candidates"
                aria-describedby="search-help"
                type="search"
                autoComplete="off"
                spellCheck={false}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowDown' || !hits[0]) return;
                  e.preventDefault();
                  document.querySelector<HTMLElement>('[data-row-link]')?.focus();
                }}
                placeholder="Name, skill or anything in a resume"
                className="pl-10 text-[15px]"
              />
            </div>
            <SimpleSelect
              aria-label="Show"
              value={show}
              onValueChange={(v) => setShow(v as Show)}
              className="w-auto min-w-48"
              options={[
                { value: 'all', label: 'Everyone' },
                { value: 'on', label: 'On an open order' },
                { value: 'off', label: 'Not on any open order' },
                ...(same.size ? [{ value: 'same', label: `Same names (${same.size})` }] : []),
              ]}
            />
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 text-small text-muted-foreground">
            <p id="search-help">
              Use OR, NOT and &ldquo;exact phrases&rdquo;. Names match even when misspelled.
            </p>
            <p role="status" className="tabular-nums">
              {terms.length + not.length || show !== 'all'
                ? `${hits.length.toLocaleString('en-US')} found`
                : total !== null && total > loaded.length
                  ? `Newest ${loaded.length.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} people. Search to find anyone.`
                  : `${loaded.length.toLocaleString('en-US')} people`}
              {searching ? ', reading resumes…' : ''}
            </p>
          </div>
          {found?.failed ? (
            <p role="alert" className="text-small text-danger">
              Resumes could not be searched just now. These are matches on name, headline, email and
              city.
            </p>
          ) : null}
          {found?.capped ? (
            <p className="text-small text-muted-foreground">
              Showing the {RESUME_LIMIT} strongest resume matches. Add a word to narrow it.
            </p>
          ) : null}
        </div>

        {hits.length ? (
          <DataTable
            caption="Candidates. Arrow keys move between people, Space previews, X selects."
            columns={COLUMNS}
            data={hits}
            rowId={(h) => h.person.id}
            rowLabel={(h) => h.person.fullName}
            selected={selected}
            onSelectedChange={setSelected}
            activeId={person?.id}
            columnVisibility={person && reading.wide ? { city: false, resume: false } : undefined}
            onPreview={(h, by) => reading.toggle(h.person.id, by)}
            onMove={(h) => reading.follow(h.person.id)}
            onEscape={reading.close}
          />
        ) : (
          <div className="rounded-lg bg-card p-10 text-center shadow-card">
            <p className="text-heading">{searching ? 'Reading resumes…' : 'Nobody matches'}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Try fewer words, or join alternatives with OR.
            </p>
            <Button
              variant="outline"
              className="mt-4"
              onClick={() => {
                setQuery('');
                setShow('all');
              }}
            >
              Show everyone
            </Button>
          </div>
        )}

        <p className="hidden text-small text-muted-foreground lg:block">
          In the list: <kbd className="font-semibold">↑ ↓</kbd> or{' '}
          <kbd className="font-semibold">J K</kbd> move, <kbd className="font-semibold">Space</kbd>{' '}
          reads the resume, <kbd className="font-semibold">X</kbd> selects,{' '}
          <kbd className="font-semibold">Enter</kbd> opens the profile.
        </p>

        <SelectionBar
          count={chosen.length}
          hidden={hiddenChosen}
          onAdd={() => setAdding(chosen)}
          onClear={() => setSelected(new Set())}
        />
      </div>

      <ReadingPane reading={reading} name={person?.fullName}>
        {person ? (
          <CandidatePreview
            person={person}
            terms={terms}
            base={candidateBase}
            onAdd={() => setAdding([person])}
          />
        ) : null}
      </ReadingPane>

      {adding ? (
        <AddToJobDialog
          people={adding}
          jobs={jobs}
          base={applicationBase}
          jobBase={jobBase}
          onClose={() => setAdding(null)}
          onDone={() => {
            setAdding(null);
            setSelected(new Set());
          }}
        />
      ) : null}
    </div>
  );
}
