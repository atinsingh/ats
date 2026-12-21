import Link from 'next/link';
import { cn } from '@jobocate/ui';

import { FIGURE_TEXT, type Figure, type FigureState, type FloorRow } from '../../lib/home/floor';
import { STAGES, STAGE_LABEL } from '../../lib/pipeline/summary';

/** Orders drawn before the rest are left to the Pipeline page. */
const MAX_ROWS = 6;

/** One person from the brand symbol. Outline means quiet, so state never rests on colour alone. */
export function PersonFigure({ state, className }: { state: FigureState; className?: string }) {
  const quiet = state === 'quiet';
  return (
    <svg
      viewBox="0 0 26 62"
      aria-hidden="true"
      focusable="false"
      className={cn(`figure-${state}`, className)}
      fill={quiet ? 'none' : 'currentColor'}
      stroke={quiet ? 'currentColor' : 'none'}
      strokeWidth={quiet ? 2.5 : 0}
      strokeDasharray={quiet ? '4 3' : undefined}
    >
      <circle cx="13" cy="12" r="10" />
      <rect x="2" y="26" width="22" height="34" rx="11" />
    </svg>
  );
}

function Person({ f, job, stage }: { f: Figure; job: string; stage: string }) {
  const name = f.name ?? 'Name not found';
  return (
    <Link
      href={`/recruiter/candidates/${f.candidateId}?app=${f.applicationId}`}
      prefetch={false}
      aria-label={`${name}, ${stage} for ${job}. ${FIGURE_TEXT[f.state]}.`}
      title={f.name ?? undefined}
      className="group flex w-14 flex-col items-center gap-1 rounded-md py-1"
    >
      <PersonFigure
        state={f.state}
        className="h-11 transition-transform duration-base ease-standard group-hover:-translate-y-0.5"
      />
      <span className="w-full truncate text-center text-caption group-hover:underline">
        {f.name?.split(' ')[0] ?? '?'}
      </span>
    </Link>
  );
}

/** One job's people on the stage: how many stand at each step, and who. */
export function JobFloor({ row }: { row: FloorRow }) {
  return (
    <section aria-label="People on this job" className="stage rounded-xl p-5 sm:p-6">
      {row.failed ? (
        <p>The people on this job could not be loaded. Reload the page to try again.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 lg:grid-cols-6">
          {STAGES.map((s) => {
            const { shown, more } = row.stages[s];
            const total = shown.length + more;
            return (
              <li key={s} className="min-w-0">
                <p className={cn('text-metric', total === 0 && 'stage-muted')}>{total}</p>
                <p className="text-small stage-muted">{STAGE_LABEL[s]}</p>
                <div className="mt-2 flex flex-wrap items-end">
                  {shown.map((f) => (
                    <Person key={f.applicationId} f={f} job={row.title} stage={STAGE_LABEL[s]} />
                  ))}
                  {more ? <span className="px-2 pb-1 text-small stage-muted">+{more}</span> : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Every open order, with the people on it standing at their stage. */
export function Floor({ rows, entrance = false }: { rows: FloorRow[]; entrance?: boolean }) {
  const shown = rows.slice(0, MAX_ROWS);
  return (
    <section
      aria-labelledby="floor-title"
      className={cn('flex flex-col gap-4', entrance && 'floor-entrance')}
    >
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <h2 id="floor-title" className="text-section-title">
          Who is where
        </h2>
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-small stage-muted">
          {(['review', 'moving', 'quiet'] as const).map((s) => (
            <li key={s} className="flex items-center gap-2">
              <PersonFigure state={s} className="h-5" />
              {FIGURE_TEXT[s]}
            </li>
          ))}
        </ul>
      </div>

      <div>
        <div
          aria-hidden="true"
          className="hidden gap-2 border-b pb-2 text-small stage-line stage-muted lg:grid lg:grid-cols-[minmax(11rem,1.5fr)_repeat(6,minmax(0,1fr))]"
        >
          <span>Open order</span>
          {STAGES.map((s) => (
            <span key={s}>{STAGE_LABEL[s]}</span>
          ))}
        </div>
        <ul>
          {shown.map((r) => (
            <li
              key={r.jobId}
              className="grid gap-2 border-b py-3 stage-line last:border-b-0 lg:grid-cols-[minmax(11rem,1.5fr)_repeat(6,minmax(0,1fr))] lg:items-center"
            >
              <Link
                href={`/recruiter/jobs/${r.jobId}/applications`}
                prefetch={false}
                className="flex min-h-target items-center rounded-md pr-3 text-heading hover:underline"
              >
                {r.title}
              </Link>
              {r.failed ? (
                <p className="text-small stage-muted lg:col-span-6">
                  The people on this order could not be loaded. Open it to try again.
                </p>
              ) : r.people === 0 ? (
                <p className="text-small stage-muted lg:col-span-6">
                  Nobody yet.{' '}
                  <Link
                    href={`/recruiter/jobs/${r.jobId}/vault`}
                    prefetch={false}
                    className="inline-flex min-h-target items-center font-semibold underline underline-offset-4"
                  >
                    Find people in your database
                    <span className="sr-only"> for {r.title}</span>
                  </Link>
                </p>
              ) : (
                STAGES.map((s) => {
                  const cell = r.stages[s];
                  return (
                    <div
                      key={s}
                      className={cn(
                        'min-w-0 items-center gap-2 lg:flex',
                        cell.shown.length ? 'flex' : 'hidden',
                      )}
                    >
                      {cell.shown.length ? (
                        <>
                          <span className="w-24 shrink-0 text-small stage-muted lg:hidden">
                            {STAGE_LABEL[s]}
                          </span>
                          <div className="flex flex-wrap items-end">
                            {cell.shown.map((f) => (
                              <Person
                                key={f.applicationId}
                                f={f}
                                job={r.title}
                                stage={STAGE_LABEL[s]}
                              />
                            ))}
                            {cell.more ? (
                              <Link
                                href={`/recruiter/jobs/${r.jobId}/applications`}
                                prefetch={false}
                                className="flex min-h-target items-center rounded-md px-2 text-small font-semibold hover:underline"
                              >
                                +{cell.more}
                                <span className="sr-only">
                                  {' '}
                                  more at {STAGE_LABEL[s]} for {r.title}
                                </span>
                              </Link>
                            ) : null}
                          </div>
                        </>
                      ) : null}
                    </div>
                  );
                })
              )}
            </li>
          ))}
        </ul>
      </div>
      {rows.length > MAX_ROWS ? (
        <Link
          href="/recruiter/jobs?status=PUBLISHED"
          prefetch={false}
          className="inline-flex min-h-target items-center self-start font-semibold underline underline-offset-4"
        >
          See all open orders
        </Link>
      ) : null}
    </section>
  );
}
