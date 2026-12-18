'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  Button,
  Card,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@jobocate/ui';

import {
  formatDollars,
  formatShare,
  funnelStall,
  toCsv,
  type AgentRow,
  type FunnelStep,
  type SourceRow,
} from '../../lib/reports/reports';

function download(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function Section({
  id,
  title,
  hint,
  onExport,
  empty,
  children,
}: {
  id: string;
  title: string;
  hint: string;
  onExport: () => void;
  /** Shown instead of the table when there is nothing to count yet. */
  empty?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card asChild>
      <section aria-labelledby={id} className="flex min-w-0 flex-col gap-3 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id={id} className="font-display text-[22px] leading-7">
              {title}
            </h2>
            <p className="text-caption text-muted-foreground">{hint}</p>
          </div>
          {empty ? null : (
            <Button variant="outline" size="sm" className="min-h-target" onClick={onExport}>
              Export CSV
            </Button>
          )}
        </div>
        {empty ?? (
          // Focusable so keyboard users can scroll a wide table (IATS-246).
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={title}>
            {children}
          </div>
        )}
      </section>
    </Card>
  );
}

function Empty({ text, href, action }: { text: string; href: string; action: string }) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed border-border px-4 py-5">
      <p className="text-sm text-muted-foreground">{text}</p>
      <Button asChild variant="outline" size="sm" className="min-h-target">
        <Link href={href}>{action}</Link>
      </Button>
    </div>
  );
}

/** The page that moves people into the stage nobody has reached. */
const NEXT_ACTION: Record<string, { href: string; label: string }> = {
  Reviewed: { href: '/recruiter/applications', label: 'Review applications' },
  Submitted: { href: '/recruiter/submittals', label: 'Submit reviewed people' },
  Interviewed: { href: '/recruiter/interviews', label: 'Book interviews' },
  Offer: { href: '/recruiter/placements', label: 'Open Placements' },
  Started: { href: '/recruiter/placements', label: 'Open Placements' },
};

const th = 'px-3 py-2 font-semibold';
const num = 'px-3 py-2 text-right tabular-nums';

export function ReportsBoard({
  funnel,
  sources,
  agents,
  representative,
}: {
  funnel: FunnelStep[];
  sources: SourceRow[];
  agents: AgentRow[];
  representative: boolean;
}) {
  const stall = funnelStall(funnel);
  const nothingSubmitted = sources.every((s) => s.submitted === 0 && s.started === 0);
  return (
    <div className="flex flex-col gap-5">
      {representative ? (
        <p role="note" className="rounded-lg bg-info-soft px-4 py-3 text-sm text-info">
          Representative data. Reporting is not connected yet, so these figures are samples.
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">
          From applications, submittals, interviews, offers, placements and agent drafts in the last
          90 days. Spend, edits and time saved are not tracked yet, so they show –.
        </p>
      )}

      <Section
        id="funnel-title"
        title="Funnel"
        hint="All jobs on your desk. Agents prepare; people decide every move."
        onExport={() =>
          download(
            'funnel.csv',
            toCsv(
              ['Stage', 'Count', 'Of previous', 'Of top'],
              funnel.map((s) => [
                s.stage,
                s.count,
                formatShare(s.ofPrevious),
                formatShare(s.ofTop),
              ]),
            ),
          )
        }
      >
        <Table className="sm:min-w-[480px]">
          <TableCaption className="sr-only">
            Candidates at each stage, with the share kept from the stage before. A dash means the
            stage has more people than the one before it, because some skip a step.
          </TableCaption>
          <TableHeader>
            <TableRow className="border-b border-border text-left text-caption text-muted-foreground">
              <TableHead scope="col" className={th}>
                Stage
              </TableHead>
              <TableHead scope="col" className={`${th} hidden w-1/2 sm:table-cell`}>
                <span className="sr-only">Bar</span>
              </TableHead>
              <TableHead scope="col" className={`${th} text-right`}>
                Count
              </TableHead>
              <TableHead scope="col" className={`${th} text-right`}>
                From previous
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {funnel.map((s) => (
              <TableRow key={s.stage}>
                <th scope="row" className="whitespace-nowrap px-3 py-2 text-left font-medium">
                  {s.stage}
                </th>
                <TableCell className="hidden px-3 py-2 sm:table-cell">
                  <div className="h-2 rounded-full bg-muted" aria-hidden="true">
                    <div
                      className="h-2 rounded-full bg-foreground"
                      style={{ width: `${Math.max(s.ofTop * 100, s.count ? 1 : 0)}%` }}
                    />
                  </div>
                </TableCell>
                <TableCell className={num}>{s.count.toLocaleString('en-US')}</TableCell>
                <TableCell className={`${num} text-muted-foreground`}>
                  {formatShare(s.ofPrevious)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {stall ? (
          <div className="flex flex-col items-start gap-3 rounded-lg bg-warning-soft px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-warning">
              <span className="font-semibold">The funnel stops at {stall.last}.</span>{' '}
              {stall.count.toLocaleString('en-US')} {stall.count === 1 ? 'person' : 'people'}{' '}
              reached it; nobody has reached {stall.next} yet.
            </p>
            <Button asChild size="sm" className="min-h-target shrink-0">
              <Link href={NEXT_ACTION[stall.next]?.href ?? '/recruiter/applications'}>
                {NEXT_ACTION[stall.next]?.label ?? 'Open Applications'}
              </Link>
            </Button>
          </div>
        ) : null}
      </Section>

      <div className="grid gap-5 xl:grid-cols-2">
        <Section
          id="sources-title"
          title="Where starts came from"
          hint="Spend is what the period cost; free sources cost $0 per start."
          empty={
            nothingSubmitted ? (
              <Empty
                text="No submittals or starts in this period, so there is nothing to credit to a source yet."
                href="/recruiter/submittals"
                action="Open Submittals"
              />
            ) : undefined
          }
          onExport={() =>
            download(
              'sources.csv',
              toCsv(
                ['Source', 'Submitted', 'Started', 'Spend', 'Spend note', 'Cost per start'],
                sources.map((s) => [
                  s.source,
                  s.submitted,
                  s.started,
                  s.spend,
                  s.spendNote ?? '',
                  s.costPerStart === null ? '' : Math.round(s.costPerStart),
                ]),
              ),
            )
          }
        >
          <Table className="min-w-[480px]">
            <TableCaption className="sr-only">
              Submittals, starts and cost per start by source.
            </TableCaption>
            <TableHeader>
              <TableRow className="border-b border-border text-left text-caption text-muted-foreground">
                <TableHead scope="col" className={th}>
                  Source
                </TableHead>
                <TableHead scope="col" className={`${th} text-right`}>
                  Submitted
                </TableHead>
                <TableHead scope="col" className={`${th} text-right`}>
                  Started
                </TableHead>
                <TableHead scope="col" className={`${th} text-right`}>
                  Spend
                </TableHead>
                <TableHead scope="col" className={`${th} text-right`}>
                  Per start
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sources.map((s) => (
                <TableRow key={s.source}>
                  <th scope="row" className="px-3 py-2 text-left font-medium">
                    {s.source}
                  </th>
                  <TableCell className={num}>{s.submitted}</TableCell>
                  <TableCell className={num}>{s.started}</TableCell>
                  <TableCell className={num}>
                    {formatDollars(s.spend)}
                    {s.spendNote ? (
                      <span className="block text-caption text-muted-foreground">
                        {s.spendNote}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className={num}>{formatDollars(s.costPerStart)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Section>

        <Section
          id="agents-title"
          title="Agent results"
          hint="Of the proposals people decided. Edited and rejected drafts train nothing outside your firm."
          empty={
            agents.length === 0 ? (
              <Empty
                text="Nobody has decided an agent proposal in this period yet."
                href="/recruiter/review"
                action="Open Approvals"
              />
            ) : undefined
          }
          onExport={() =>
            download(
              'agents.csv',
              toCsv(
                [
                  'Agent',
                  'Proposals',
                  'Decided',
                  'Approved as is',
                  'Edited',
                  'Rejected',
                  'Hours saved',
                ],
                agents.map((a) => [
                  a.agent,
                  a.proposals,
                  a.decided,
                  formatShare(a.approvedShare),
                  formatShare(a.editedShare),
                  formatShare(a.rejectedShare),
                  a.hoursSaved,
                ]),
              ),
            )
          }
        >
          <Table className="min-w-[480px]">
            <TableCaption className="sr-only">
              How often people approved, edited or rejected each agent&apos;s proposals.
            </TableCaption>
            <TableHeader>
              <TableRow className="border-b border-border text-left text-caption text-muted-foreground">
                <TableHead scope="col" className={th}>
                  Agent
                </TableHead>
                <TableHead scope="col" className={`${th} text-right`}>
                  Proposals
                </TableHead>
                <TableHead scope="col" className={`${th} text-right`}>
                  As is
                </TableHead>
                <TableHead scope="col" className={`${th} text-right`}>
                  Edited
                </TableHead>
                <TableHead scope="col" className={`${th} text-right`}>
                  Rejected
                </TableHead>
                <TableHead scope="col" className={`${th} text-right`}>
                  Hours saved
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {agents.map((a) => (
                <TableRow key={a.agent}>
                  <th scope="row" className="px-3 py-2 text-left font-medium">
                    {a.agent}
                  </th>
                  <TableCell className={num}>{a.proposals}</TableCell>
                  <TableCell className={num}>{formatShare(a.approvedShare)}</TableCell>
                  <TableCell className={num}>{formatShare(a.editedShare)}</TableCell>
                  <TableCell className={num}>{formatShare(a.rejectedShare)}</TableCell>
                  <TableCell className={num}>{a.hoursSaved ?? '–'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Section>
      </div>
      <p className="text-caption text-muted-foreground">
        Your desk, last 90 days. Hours saved are estimates from your firm&apos;s per-task times.
      </p>
    </div>
  );
}
