import Link from 'next/link';

import {
  Card,
  cn,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@jobocate/ui';

import { RecruiterShell } from '../../../components/RecruiterShell';
import { localDay } from '../../../lib/interviews/interviews';
import {
  ENDING_DAYS,
  MARGIN_FLOOR,
  STATUS_LABEL,
  formatDate,
  formatPercent,
  margin,
  placementFlags,
  placementStatus,
  placementTotals,
  sortPlacements,
  type Flag,
  type PlacementStatus,
} from '../../../lib/placements/placements';
import { matchText } from '../../../lib/placements/redeploy';
import { loadRedeployMatches } from '../../../lib/placements/redeploy-live';
import { representativePlacements } from '../../../lib/placements/representative';
import { loadPlacements } from '../../../lib/live/loaders';
import { readRecruiterConfig } from '../../../lib/recruiter-config';

export const dynamic = 'force-dynamic';

/** Representative firm setting until firm settings exist. */
const FIRM_TIME_ZONE = 'America/Toronto';

const STATUS_TONE: Record<PlacementStatus, string> = {
  starting: 'bg-info-soft text-info',
  active: 'bg-success-soft text-success',
  ending: 'bg-warning-soft text-warning',
  ended: 'bg-muted text-muted-foreground',
};

const FLAG_TONE: Record<Flag['tone'], string> = {
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
  info: 'bg-info-soft text-info',
};

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <Card className="p-4">
      <p className="text-caption text-muted-foreground">{label}</p>
      <p className="mt-1 font-display text-[28px] leading-9 tabular-nums">{value}</p>
      {note ? <p className="text-caption text-muted-foreground">{note}</p> : null}
    </Card>
  );
}

export default async function PlacementsPage() {
  // Real placements whenever application-service answers; otherwise labelled representative
  // data. Pay, bill and timesheets stay in the back office; this view is read-only.
  const cfg = await readRecruiterConfig();
  const today = localDay(new Date(), FIRM_TIME_ZONE);
  const live = await loadPlacements(cfg);
  const all = live ?? representativePlacements(today);
  const rows = sortPlacements(all, today);
  const totals = placementTotals(all, today);
  // Redeployment suggestions need real people; samples never get matched to real orders.
  const matches = live ? await loadRedeployMatches(cfg, live, today) : null;

  return (
    <RecruiterShell
      title="Placements"
      subtitle="People on assignment from your desk. Pay, bill and timesheets run in your back office; this shows them so you can act on extensions and redeployment."
    >
      <div className="flex flex-col gap-4">
        {live === null ? (
          <p role="note" className="rounded-lg bg-info-soft px-4 py-3 text-sm text-info">
            Representative data. The placement service could not be reached, so these placements are
            samples.
          </p>
        ) : null}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="On assignment" value={String(totals.onAssignment)} />
          <Stat label="Starting soon" value={String(totals.starting)} />
          <Stat
            label="Ending soon"
            value={String(totals.endingSoon)}
            note={`Within ${ENDING_DAYS} days`}
          />
          <Stat
            label="Average margin"
            value={totals.averageMargin === null ? '–' : formatPercent(totals.averageMargin)}
            note={`Floor ${Math.round(MARGIN_FLOOR * 100)}%`}
          />
        </div>

        <Card asChild>
          <section aria-label="Placements" className="overflow-x-auto">
            <Table className="min-w-[900px]">
              <TableCaption className="sr-only">
                Placements, those needing action first: ending within {ENDING_DAYS} days without an
                agreed extension, an extension asked, or a margin below the floor.
              </TableCaption>
              <TableHeader>
                <TableRow className="border-b border-border text-left text-caption text-muted-foreground">
                  <TableHead scope="col" className="px-4 py-3 font-semibold">
                    Contractor
                  </TableHead>
                  <TableHead scope="col" className="px-3 py-3 font-semibold">
                    Client and role
                  </TableHead>
                  <TableHead scope="col" className="px-3 py-3 font-semibold">
                    Start
                  </TableHead>
                  <TableHead scope="col" className="px-3 py-3 font-semibold">
                    End
                  </TableHead>
                  <TableHead scope="col" className="px-3 py-3 text-right font-semibold">
                    Bill / pay per hour
                  </TableHead>
                  <TableHead scope="col" className="px-3 py-3 text-right font-semibold">
                    Margin
                  </TableHead>
                  <TableHead scope="col" className="px-4 py-3 font-semibold">
                    Status
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((p) => {
                  const status = placementStatus(p, today);
                  const flags = placementFlags(p, today);
                  const fits = matches?.get(p.id);
                  return (
                    <TableRow key={p.id}>
                      <th scope="row" className="whitespace-nowrap px-4 py-3 text-left font-medium">
                        {p.contractor}
                      </th>
                      <TableCell className="px-3 py-3">
                        {p.client}
                        <span className="block text-caption text-muted-foreground">{p.role}</span>
                      </TableCell>
                      <TableCell className="whitespace-nowrap px-3 py-3">
                        {formatDate(p.start)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap px-3 py-3">
                        {formatDate(p.end)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                        ${p.bill} / ${p.pay}
                      </TableCell>
                      <TableCell
                        className={cn(
                          'px-3 py-3 text-right tabular-nums',
                          margin(p) < MARGIN_FLOOR && 'font-semibold text-danger',
                        )}
                      >
                        {formatPercent(margin(p))}
                      </TableCell>
                      <TableCell className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={cn(
                              'rounded-sm px-2 py-0.5 text-caption font-semibold',
                              STATUS_TONE[status],
                            )}
                          >
                            {STATUS_LABEL[status]}
                          </span>
                          {flags.map((f) => (
                            <span
                              key={f.label}
                              className={cn(
                                'rounded-sm px-2 py-0.5 text-caption font-semibold',
                                FLAG_TONE[f.tone],
                              )}
                            >
                              {f.label}
                            </span>
                          ))}
                        </div>
                        {fits ? (
                          <div className="mt-1.5 text-caption text-muted-foreground">
                            <span>{matchText(fits)}</span>
                            {fits.length ? (
                              <ul className="mt-0.5 flex flex-col gap-0.5">
                                {fits.map((m) => (
                                  <li key={m.jobId}>
                                    <Link
                                      href={`/recruiter/jobs/${encodeURIComponent(m.jobId)}/vault`}
                                      className="font-medium text-foreground underline-offset-2 hover:underline"
                                    >
                                      {m.title}
                                    </Link>{' '}
                                    <span className="tabular-nums">Fit {m.score}</span>
                                    {m.missing.length
                                      ? `, missing ${m.missing.slice(0, 2).join(', ')}`
                                      : ''}
                                  </li>
                                ))}
                              </ul>
                            ) : null}
                          </div>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </section>
        </Card>
        <p className="text-caption text-muted-foreground">
          Margin is (bill − pay) ÷ bill, before burden. Ended placements are not shown. For anyone
          ending soon without an extension, open orders they fit are listed under their status,
          ranked with the same Fit score as the vault. You decide who to call.
        </p>
      </div>
    </RecruiterShell>
  );
}
