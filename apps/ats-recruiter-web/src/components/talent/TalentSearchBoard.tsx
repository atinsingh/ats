'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import type { TalentMatch } from '@jobocate/api-sdk';
import {
  Button,
  DataTable,
  Input,
  Label,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
  type ColumnDef,
} from '@jobocate/ui';

import type { Person } from '../../lib/candidates/workbench';
import { STAGE_LABEL, STAGES } from '../../lib/pipeline/summary';
import type { PickableJob } from '../../lib/jobs/pick';
import { availabilityText, jobToParts } from '../../lib/talent/live';
import {
  SOURCES,
  buildString,
  openUrl,
  partsProblem,
  toParts,
  toText,
  type SearchParts,
  type SearchText,
  type Source,
} from '../../lib/talent/talent';
import { AddToJobDialog } from '../candidates/AddToJobDialog';
import { CandidatePreview } from '../candidates/CandidatePreview';
import { ReadingPane, SelectionBar, useReading } from '../candidates/ReadingPane';
import { JobPicker } from '../jobs/JobPicker';

/** The most people candidate-service returns for one search. */
const LIMIT = 50;
/** The first tab; the others are outside sites. */
const OURS = 'ours';
const EMPTY: SearchText = { titles: '', must: '', exclude: '', place: '' };

const FIELDS: { key: keyof SearchText; label: string; hint: string; wide?: boolean }[] = [
  {
    key: 'must',
    label: 'Must have',
    hint: 'Commas between skills. Use “or” for alternatives: oracle or postgres.',
    wide: true,
  },
  { key: 'titles', label: 'Job titles', hint: 'Any one of these counts.' },
  { key: 'place', label: 'Near', hint: 'City or province. Separate places with “or”.' },
  { key: 'exclude', label: 'Leave out titles', hint: 'Checked against their headline only.' },
];

const yearsOf = (job: PickableJob | null) => String(job?.experienceMinYears ?? '');

type Result = { key: string; rows: TalentMatch[] | null };

/** Runs the search a moment after typing stops; an older answer never replaces a newer one. */
function useTalentSearch(base: string, parts: SearchParts, minYears: number) {
  const key = partsProblem(parts)
    ? ''
    : JSON.stringify({
        titles: parts.titles,
        skills: parts.skills,
        exclude: parts.exclude,
        // "Toronto, ON" is looked up as the city.
        places: parts.locations.map((l) => l.split(',')[0]!.trim()).filter(Boolean),
        minYears,
        limit: LIMIT,
      });
  const [result, setResult] = useState<Result | null>(null);
  useEffect(() => {
    if (!key) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`${base}/api/v1/candidates/search`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: key,
          signal: abort.signal,
        });
        if (!res.ok) throw new Error(String(res.status));
        setResult({ key, rows: (await res.json()) as TalentMatch[] });
      } catch {
        if (!abort.signal.aborted) setResult({ key, rows: null });
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [base, key]);
  const current = key !== '' && result?.key === key;
  return {
    /** The last answer stays on screen while the next one is on its way. */
    rows: key ? (result?.rows ?? []) : [],
    searching: key !== '' && !current,
    failed: current && result.rows === null,
  };
}

type Row = { match: TalentMatch; person: Person };

const stageOn = (p: Person, jobId: string) => p.orders?.find((o) => o.jobId === jobId)?.stage;

const columnsFor = (jobId: string | undefined): ColumnDef<Row>[] => [
  {
    id: 'name',
    header: 'Person',
    accessorFn: (r) => r.person.fullName,
    cell: ({ row: { original: r } }) => (
      <span className="flex min-w-0 flex-col">
        <Link
          id={`person-${r.person.id}`}
          data-row-link
          href={`/recruiter/candidates/${encodeURIComponent(r.person.id)}`}
          prefetch={false}
          className="truncate rounded-sm font-semibold underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {r.person.fullName}
        </Link>
        <span className="truncate text-caption text-muted-foreground">{r.person.headline}</span>
      </span>
    ),
  },
  {
    id: 'found',
    header: 'Found',
    accessorFn: (r) => r.match.found / r.match.of,
    cell: ({ row: { original: r } }) => (
      <span className="flex min-w-0 flex-col">
        <span className="font-semibold tabular-nums">
          {r.match.found} of {r.match.of}
        </span>
        <span
          className="truncate text-caption text-muted-foreground"
          title={r.match.matched.join(', ')}
        >
          {r.match.matched.join(', ')}
        </span>
      </span>
    ),
  },
  {
    id: 'missing',
    header: 'Not mentioned',
    enableSorting: false,
    meta: { className: 'hidden sm:table-cell' },
    cell: ({ row: { original: r } }) => (
      <span className="block truncate text-muted-foreground" title={r.match.missing.join(', ')}>
        {r.match.missing.join(', ') || 'Nothing'}
      </span>
    ),
  },
  ...(!jobId
    ? []
    : [
        {
          id: 'stage',
          header: 'This job',
          accessorFn: (r: Row) => {
            const stage = stageOn(r.person, jobId);
            return stage ? STAGES.indexOf(stage) : -1;
          },
          meta: { className: 'hidden md:table-cell' },
          cell: ({ row: { original: r } }) => {
            const stage = stageOn(r.person, jobId);
            if (stage) return STAGE_LABEL[stage];
            return (
              <span className="text-muted-foreground">
                {r.person.orders === null ? 'Not loaded' : 'Not on it'}
              </span>
            );
          },
        } satisfies ColumnDef<Row>,
      ]),
  {
    id: 'city',
    header: 'City',
    accessorFn: (r) => r.match.locationCity ?? '',
    meta: { className: 'hidden lg:table-cell' },
    cell: ({ row: { original: r } }) => r.match.locationCity,
  },
  {
    id: 'available',
    header: 'Can start',
    accessorFn: (r) => availabilityText(r.match.availability),
    meta: { className: 'hidden lg:table-cell' },
    cell: ({ row: { original: r } }) => (
      <span className="text-muted-foreground">{availabilityText(r.match.availability)}</span>
    ),
  },
];

/**
 * Talent search: start from a job's must-haves, change anything, and the firm's own database
 * answers as you type. The same words open on LinkedIn, Google and the job boards.
 * It ranks; only the recruiter adds anyone to a job.
 */
export function TalentSearchBoard({
  people,
  jobs,
  initialJob,
  jobsFailed,
  onAssignment,
  candidateBase,
  applicationBase,
  jobBase,
}: {
  people: Person[];
  /** The newest open jobs; the picker searches the rest. */
  jobs: PickableJob[];
  /** The job in the address, or the newest one. */
  initialJob: PickableJob | null;
  jobsFailed: boolean;
  /** People working a placement today, or null when that could not be loaded. */
  onAssignment: string[] | null;
  candidateBase: string;
  applicationBase: string;
  jobBase: string;
}) {
  const [job, setJob] = useState(initialJob);
  const [text, setText] = useState<SearchText>(initialJob ? toText(jobToParts(initialJob)) : EMPTY);
  const [years, setYears] = useState(yearsOf(initialJob));
  const [showPlaced, setShowPlaced] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState<Person[] | null>(null);
  const [place, setPlace] = useState<typeof OURS | Source>(OURS);
  const reading = useReading();

  const parts = useMemo(() => toParts(text), [text]);
  const problem = partsProblem(parts);
  const { rows, searching, failed } = useTalentSearch(
    candidateBase,
    parts,
    Math.min(60, Number.parseInt(years, 10) || 0),
  );
  const columns = useMemo(() => columnsFor(job?.id), [job?.id]);
  const terms = useMemo(
    () => [...parts.titles, ...parts.skills.flat()].map((t) => t.toLowerCase()),
    [parts],
  );

  const byId = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
  const placed = useMemo(() => new Set(onAssignment), [onAssignment]);
  const all: Row[] = useMemo(
    () =>
      rows.map((match) => ({
        match,
        person: byId.get(match.id) ?? {
          id: match.id,
          fullName: match.fullName,
          email: '',
          headline: match.headline ?? null,
          city: match.locationCity ?? null,
          resume: null,
          // Everyone in play is loaded, so someone who is not has no open order.
          orders: people.some((p) => p.orders !== null) ? [] : null,
        },
      })),
    [rows, byId, people],
  );
  const shown = useMemo(
    () => (showPlaced ? all : all.filter((r) => !placed.has(r.person.id))),
    [all, placed, showPlaced],
  );
  const placedCount = all.filter((r) => placed.has(r.person.id)).length;

  const person = shown.find((r) => r.person.id === reading.id)?.person ?? null;
  const chosen = [...selected].flatMap(
    (id) => byId.get(id) ?? all.find((r) => r.person.id === id)?.person ?? [],
  );
  const shownIds = new Set(shown.map((r) => r.person.id));

  function pickJob(next: PickableJob | null) {
    setJob(next);
    setText(next ? toText(jobToParts(next)) : EMPTY);
    setYears(yearsOf(next));
    setSelected(new Set());
    // A reload or a shared link comes back to the same job.
    window.history.replaceState(null, '', next ? `?job=${next.id}` : window.location.pathname);
  }

  async function copy(search: string) {
    try {
      await navigator.clipboard.writeText(search);
      toast.success('Search string copied.');
    } catch {
      toast.error('Could not copy. Select the string and copy it yourself.');
    }
  }

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col gap-4 px-4 py-5 sm:px-6">
        <form
          role="search"
          aria-label="Talent"
          onSubmit={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            // From any box, Enter or the down arrow goes to the first person.
            if (!(e.target instanceof HTMLInputElement) || !['Enter', 'ArrowDown'].includes(e.key))
              return;
            e.preventDefault();
            document.querySelector<HTMLElement>('[data-row-link]')?.focus();
          }}
          className="grid gap-x-4 gap-y-3 rounded-xl bg-card p-4 shadow-card md:grid-cols-2 xl:grid-cols-3"
        >
          <div className="flex flex-col gap-1 ">
            <Label htmlFor="talent-job">Searching for</Label>
            <JobPicker
              id="talent-job"
              recent={jobs}
              value={job}
              onPick={pickJob}
              base={jobBase}
              noneLabel="No job, just search"
            />
            {jobsFailed ? (
              <p role="alert" className="text-small text-danger">
                Your jobs could not be loaded. You can still search.
              </p>
            ) : null}
          </div>
          {FIELDS.map((f) => (
            <div key={f.key} className={`flex flex-col gap-1 ${f.wide ? 'xl:col-span-2' : ''}`}>
              <Label htmlFor={`talent-${f.key}`}>{f.label}</Label>
              <Input
                id={`talent-${f.key}`}
                aria-describedby={`talent-${f.key}-hint`}
                autoComplete="off"
                spellCheck={false}
                value={text[f.key]}
                onChange={(e) => setText((t) => ({ ...t, [f.key]: e.target.value }))}
              />
              <p id={`talent-${f.key}-hint`} className="text-caption text-muted-foreground">
                {f.hint}
              </p>
            </div>
          ))}
          <div className="flex flex-col gap-1">
            <Label htmlFor="talent-years">Years of experience, at least</Label>
            <Input
              id="talent-years"
              aria-describedby="talent-years-hint"
              inputMode="numeric"
              maxLength={2}
              value={years}
              onChange={(e) => setYears(e.target.value.replace(/\D/g, ''))}
            />
            <p id="talent-years-hint" className="text-caption text-muted-foreground">
              As read from the resume. Your database only.
            </p>
          </div>
        </form>

        <Tabs
          value={place}
          onValueChange={(v) => {
            setPlace(v as typeof place);
            reading.close();
          }}
        >
          <TabsList aria-label="Where to search" className="h-auto flex-wrap justify-start">
            <TabsTrigger value={OURS} className="min-h-target">
              Your database
            </TabsTrigger>
            {SOURCES.map((o) => (
              <TabsTrigger key={o.id} value={o.id} className="min-h-target">
                {o.label}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value={OURS} className="mt-4 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 text-small text-muted-foreground">
              <p role="status" className="tabular-nums">
                {problem
                  ? problem
                  : searching
                    ? 'Reading resumes…'
                    : failed
                      ? ''
                      : `${shown.length === 1 ? '1 person' : `${shown.length} people`} with at least one must-have`}
              </p>
              {placedCount ? (
                <Button variant="link" size="sm" onClick={() => setShowPlaced((v) => !v)}>
                  {showPlaced
                    ? `Hide ${placedCount} on assignment today`
                    : `Show ${placedCount} more on assignment today`}
                </Button>
              ) : null}
            </div>
            {onAssignment === null ? (
              <p className="text-small text-warning">
                Placements could not be loaded, so people on assignment today may be listed.
              </p>
            ) : null}
            {failed ? (
              <p role="alert" className="text-sm text-danger">
                The search did not run. Change a word or reload the page to try again.
              </p>
            ) : null}
            {rows.length >= LIMIT ? (
              <p className="text-small text-muted-foreground">
                These are the {LIMIT} strongest matches. Add a must-have to narrow it.
              </p>
            ) : null}

            {shown.length ? (
              <div aria-busy={searching}>
                <DataTable
                  caption="Matches in your database, most must-haves first. Arrow keys move between people, Space previews, X selects."
                  columns={columns}
                  data={shown}
                  rowId={(r) => r.person.id}
                  rowLabel={(r) => r.person.fullName}
                  selected={selected}
                  onSelectedChange={setSelected}
                  activeId={person?.id}
                  columnVisibility={
                    person && reading.wide
                      ? { city: false, available: false, missing: false }
                      : undefined
                  }
                  onPreview={(r, by) => reading.toggle(r.person.id, by)}
                  onMove={(r) => reading.follow(r.person.id)}
                  onEscape={reading.close}
                />
              </div>
            ) : !problem && !searching && !failed ? (
              <div className="rounded-lg bg-card p-10 text-center shadow-card">
                <p className="text-heading">Nobody in your database mentions any of these</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Try other words for the same skill, or open the same search on LinkedIn, Google or
                  a job board.
                </p>
              </div>
            ) : null}

            <SelectionBar
              count={chosen.length}
              hidden={chosen.filter((p) => !shownIds.has(p.id)).length}
              onAdd={() => setAdding(chosen)}
              onClear={() => setSelected(new Set())}
            />
          </TabsContent>
          {SOURCES.map((o) => {
            const search = problem ? '' : buildString(parts, o.id);
            return (
              <TabsContent key={o.id} value={o.id} className="mt-4 flex flex-col gap-4">
                <p className="whitespace-pre-wrap break-words rounded-xl bg-card p-5 text-body shadow-card">
                  {problem ?? search}
                </p>
                {problem ? null : (
                  <div className="flex flex-wrap items-center gap-3">
                    <Button asChild>
                      <a
                        href={openUrl(o.id, search)}
                        target="_blank"
                        rel="noreferrer"
                        onClick={() => void copy(search)}
                      >
                        Search {o.label}
                        <span className="sr-only"> (opens a new tab)</span>
                      </a>
                    </Button>
                    <Button variant="outline" onClick={() => void copy(search)}>
                      Copy search
                    </Button>
                  </div>
                )}
                <p className="max-w-prose text-small text-muted-foreground">
                  {o.note} Insyght does not read their results. When you find someone,{' '}
                  <Link href="/recruiter/import" className="font-medium underline">
                    import their resume
                  </Link>
                  .
                </p>
              </TabsContent>
            );
          })}
        </Tabs>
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
          initialJob={job}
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
