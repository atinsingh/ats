'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { cn } from '@jobocate/ui';

import { boardCells, coverageText, scanText, type BoardCell } from '../../lib/vault/board';
import { addOutcome, type AddOutcome } from '../../lib/vault/add-to-job';
import type { AssignmentNote } from '../../lib/vault/assignment';
import {
  confidenceText,
  trustText,
  yearsText,
  type FitResult,
  type Ranking,
  type Requirements,
} from '../../lib/vault/vault';

export type AddTarget = { base: string; jobId: string; tenantId: string; userId: string };

/** More skills than this do not fit as columns, so each cell carries its own name instead. */
const MAX_COLUMNS = 7;

const TONE: Record<'danger' | 'warning' | 'muted' | 'ok', string> = {
  danger: 'bg-danger-soft text-danger',
  warning: 'bg-warning-soft text-warning',
  muted: 'stage-raised',
  ok: 'bg-success-soft text-success',
};

const WIDE =
  'xl:grid xl:grid-cols-[minmax(13rem,1.6fr)_minmax(0,3fr)_3.5rem_10.5rem] xl:items-center xl:gap-4';

/**
 * People down the side, the order's skills across the top. A filled cell opens the resume line
 * behind it. The board shows what resumes say; it has no reject or contact action.
 */
export function EvidenceBoard({
  ranking,
  req,
  elapsedMs,
  assignments,
  add,
}: {
  ranking: Ranking;
  /** The requirements this ranking ran with, not the ones being edited. */
  req: Requirements;
  elapsedMs: number;
  assignments: Record<string, AssignmentNote>;
  add: AddTarget | null;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [ranking]);
  const skills = [...req.required, ...req.niceToHave];
  const columns = skills.length <= MAX_COLUMNS;
  const track = { '--skills': skills.length } as CSSProperties;

  return (
    <section
      className="stage flex flex-col gap-6 rounded-xl p-4 sm:p-8"
      aria-labelledby="vault-results"
    >
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div className="flex max-w-2xl flex-col gap-2">
          <h2
            id="vault-results"
            ref={heading}
            tabIndex={-1}
            className="text-balance text-display !outline-none"
          >
            {ranking.results.length === 0
              ? 'Nobody in your database matches yet'
              : 'Best matches in your database'}
          </h2>
          <p className="text-sm stage-muted">{ranking.note}</p>
          {ranking.notScoredUnreadable > 0 ? (
            <p className="text-sm">
              {ranking.notScoredUnreadable}{' '}
              {ranking.notScoredUnreadable === 1 ? 'person has' : 'people have'} no readable resume,
              so they could not be scored.
            </p>
          ) : null}
        </div>
        <p className="text-sm font-semibold tabular-nums" role="status">
          {scanText(ranking.scanned, elapsedMs)}
        </p>
      </div>

      {ranking.results.length ? (
        <div>
          <div className="flex flex-wrap gap-x-5 gap-y-2 border-b pb-4 text-small stage-line stage-muted">
            <span className="flex items-center gap-2">
              <span aria-hidden="true" className="evidence-found h-4 w-7 rounded-sm" />
              In the resume. Select it to see where.
            </span>
            <span className="flex items-center gap-2">
              <span aria-hidden="true" className="evidence-none h-4 w-7 rounded-sm" />
              Not mentioned
            </span>
          </div>
          {columns ? (
            <div aria-hidden="true" className={cn('hidden pt-4 text-small stage-muted', WIDE)}>
              <span>Person</span>
              <span
                className="grid gap-1.5 [grid-template-columns:repeat(var(--skills),minmax(0,1fr))]"
                style={track}
              >
                {skills.map((s) => (
                  <span key={s} className="truncate text-center" title={s}>
                    {s}
                  </span>
                ))}
              </span>
              <span className="text-right">Fit</span>
              <span />
            </div>
          ) : null}
          <ol>
            {ranking.results.map((r, i) => (
              <PersonRow
                key={r.candidateProfileId}
                index={i}
                r={r}
                req={req}
                columns={columns}
                assignment={assignments[r.candidateProfileId]}
                add={add}
              />
            ))}
          </ol>
        </div>
      ) : (
        <p className="text-sm">
          Change a must-have to nice-to-have, lower the minimum years, or import more resumes.
        </p>
      )}
    </section>
  );
}

function Cell({
  c,
  i,
  open,
  columns,
  panelId,
  onToggle,
}: {
  c: BoardCell;
  i: number;
  open: boolean;
  columns: boolean;
  panelId: string;
  onToggle: () => void;
}) {
  const base =
    'flex min-h-target w-full items-center justify-center gap-2 rounded-md px-2 text-small font-semibold';
  const name = <span className={cn('truncate', columns && 'xl:sr-only')}>{c.skill}</span>;
  if (c.state === 'found') {
    return (
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={onToggle}
        className={cn(base, 'evidence-found transition-colors')}
        style={{ '--cell': i } as CSSProperties}
      >
        <svg
          viewBox="0 0 16 16"
          aria-hidden="true"
          className="size-4 shrink-0"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.25"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m3 8.5 3.2 3.2L13 5" />
        </svg>
        {name}
        <span className="sr-only">in the resume. Show where</span>
      </button>
    );
  }
  return (
    <span className={cn(base, 'evidence-none font-normal')}>
      {name}
      <span className="sr-only">
        {c.state === 'missing' ? 'not mentioned in the resume' : 'not checked'}
      </span>
      {c.state === 'unknown' ? <span aria-hidden="true">?</span> : null}
    </span>
  );
}

function PersonRow({
  index,
  r,
  req,
  columns,
  assignment,
  add,
}: {
  index: number;
  r: FitResult;
  req: Requirements;
  columns: boolean;
  assignment?: AssignmentNote;
  add: AddTarget | null;
}) {
  const [openSkill, setOpenSkill] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [outcome, setOutcome] = useState<AddOutcome | null>(null);
  const panelId = useId();
  const cells = boardCells(req, r);
  const open = cells.find((c) => c.skill === openSkill) ?? null;
  const trust = trustText(r.trustLevel);
  const years = yearsText(r.years, req.minYears);
  const coverage = coverageText(cells);

  async function addToJob() {
    if (!add) return;
    setAdding(true);
    try {
      const res = await fetch(`${add.base.replace(/\/$/, '')}/api/v1/applications`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Jobocate-Tenant-Id': add.tenantId,
          'X-Jobocate-User-Id': add.userId,
        },
        body: JSON.stringify({
          jobId: add.jobId,
          candidateProfileId: r.candidateProfileId,
          source: 'IMPORT',
        }),
      });
      setOutcome(addOutcome(res.status, await res.text()));
    } catch {
      setOutcome(addOutcome(0, ''));
    } finally {
      setAdding(false);
    }
  }

  return (
    <li
      className="board-row border-b py-4 stage-line last:border-b-0"
      style={{ '--row': index } as CSSProperties}
    >
      <div className={cn('grid grid-cols-[minmax(0,1fr)_auto] gap-3', WIDE)}>
        <div className="min-w-0">
          <Link
            href={`/recruiter/candidates/${r.candidateProfileId}`}
            className="text-heading hover:underline"
          >
            {r.fullName}
          </Link>
          <p className="text-caption stage-muted">
            {[confidenceText(r.confidence), years?.toLowerCase()].filter(Boolean).join(', ')}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5 text-caption font-medium">
            <span className={cn('rounded-sm px-1.5 py-0.5', TONE[trust.tone])}>{trust.label}</span>
            {assignment ? (
              <span className={cn('rounded-sm px-1.5 py-0.5', TONE[assignment.tone])}>
                {assignment.label}
              </span>
            ) : null}
          </div>
        </div>

        <div
          role="group"
          aria-label={coverage ?? 'Skills in the resume'}
          className={cn(
            'order-1 col-span-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3 xl:order-none xl:col-span-1',
            columns && 'xl:[grid-template-columns:repeat(var(--skills),minmax(0,1fr))]',
          )}
          style={{ '--skills': cells.length } as CSSProperties}
        >
          {cells.map((c, i) => (
            <Cell
              key={c.skill}
              c={c}
              i={i}
              columns={columns}
              open={openSkill === c.skill}
              panelId={panelId}
              onToggle={() => setOpenSkill(openSkill === c.skill ? null : c.skill)}
            />
          ))}
        </div>

        <span
          role="img"
          aria-label={`Fit score ${r.score} of 100`}
          className="text-[28px] font-semibold leading-8 tabular-nums xl:text-right"
        >
          {r.score}
        </span>

        {add ? (
          <div className="order-2 col-span-2 text-small xl:order-none xl:col-span-1">
            {outcome?.kind === 'added' ? (
              <Link
                href={`/recruiter/candidates/${r.candidateProfileId}?app=${outcome.applicationId}`}
                className="font-semibold underline underline-offset-4"
              >
                Added to this job. Open their application
              </Link>
            ) : (
              <button
                type="button"
                disabled={adding || outcome?.kind === 'already'}
                onClick={addToJob}
                className="stage-button-quiet min-h-target w-full rounded-full px-3 font-semibold transition-colors disabled:opacity-60 sm:w-auto xl:w-full"
              >
                {adding ? 'Adding…' : `Add ${r.fullName.split(' ')[0] || 'them'} to this job`}
              </button>
            )}
            {outcome && outcome.kind !== 'added' ? (
              <p role="status" className="mt-1">
                {outcome.message}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      {open ? (
        <div id={panelId} className="stage-raised status-in mt-3 rounded-lg p-4">
          <p className="text-caption stage-muted">
            {open.evidence ? `${open.skill}, quoted from the resume` : open.skill}
          </p>
          <p className="mt-1 break-words text-body">
            {open.evidence
              ? `“${open.evidence}”`
              : 'Found in the skills read from this resume. Open their profile to check how they used it.'}
          </p>
        </div>
      ) : null}
      {r.missingInformation.length > 0 ? (
        <p className="mt-2 text-small stage-muted">{r.missingInformation.join(' ')}</p>
      ) : null}
    </li>
  );
}
