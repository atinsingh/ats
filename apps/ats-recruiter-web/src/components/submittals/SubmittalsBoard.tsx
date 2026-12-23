'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  cn,
  Icon,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@jobocate/ui';

import {
  FOLLOW_UP_BUSINESS_DAYS,
  NEEDS_YOU,
  PASS_REASONS,
  STATUS_LABEL,
  askedQuestion,
  candidateHref,
  clientSilence,
  clientsOf,
  filterSubmittals,
  followUpDue,
  followUpText,
  formatBillRate,
  repliesWaiting,
  replyStep,
  sortSubmittals,
  submittalStats,
  type Submittal,
  type SubmittalStatus,
} from '../../lib/submittals/submittals';
import { deliveryNote, statusLabelFor } from '../../lib/mail/mail';
import { Stat, StatStrip } from '../StatStrip';
import { AddPassReason } from './AddPassReason';
import { AnswerClient } from './AnswerClient';
import { LogDecision } from './LogDecision';
import { RecordReply, type ApiTarget } from './RecordReply';
import { SendFromInsyght } from './SendFromInsyght';
import { SubmittalHistory } from './SubmittalHistory';

const STATUS_TONE: Record<SubmittalStatus, string> = {
  'awaiting-approval': 'bg-info-soft text-info',
  blocked: 'bg-danger-soft text-danger',
  'client-reviewing': 'bg-muted text-foreground',
  interview: 'bg-success-soft text-success',
  offer: 'bg-success-soft text-success',
  'client-passed': 'bg-muted text-muted-foreground',
  withdrawn: 'bg-muted text-muted-foreground',
};

const STATUSES = Object.keys(STATUS_LABEL) as SubmittalStatus[];

export function SubmittalsBoard({
  submittals,
  now,
  representative,
  api,
}: {
  submittals: Submittal[];
  /** ISO time the page was rendered, so server and client agree on ages. */
  now: string;
  representative: boolean;
  /** Where replies are saved. Null on samples. */
  api: ApiTarget | null;
}) {
  const at = useMemo(() => new Date(now), [now]);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<SubmittalStatus | 'all'>('all');
  const [client, setClient] = useState('all');

  const stats = useMemo(() => submittalStats(submittals, at), [submittals, at]);
  const clients = useMemo(() => clientsOf(submittals), [submittals]);
  const rows = useMemo(
    () => sortSubmittals(filterSubmittals(submittals, { query, status, client }), at),
    [submittals, query, status, client, at],
  );
  const replies = useMemo(() => new Set(repliesWaiting(submittals)), [submittals]);
  const duplicates = submittals.filter((s) => s.block?.kind === 'duplicate');
  const filtered = query.trim() !== '' || status !== 'all' || client !== 'all';

  return (
    <div className="flex flex-col gap-4">
      {representative ? (
        <p role="note" className="rounded-lg bg-info-soft px-4 py-3 text-sm text-info">
          Representative data. The submittal service could not be reached, so these rows are
          samples. Nothing is sent from this page.
        </p>
      ) : null}

      <StatStrip>
        <Stat label="Submitted this week" value={String(stats.submittedThisWeek)} />
        <Stat
          label="Submit to interview"
          value={
            stats.submitToInterview === null ? '–' : `${Math.round(stats.submitToInterview * 100)}%`
          }
        />
        <Stat
          label="Waiting on clients"
          value={String(stats.waitingOnClients)}
          note={stats.followUpsDue ? `${stats.followUpsDue} need a follow-up` : undefined}
        />
        <Stat
          label="Median time to submit"
          value={
            stats.medianHoursToSubmit === null ? '–' : `${Math.round(stats.medianHoursToSubmit)} h`
          }
          note="From shortlist"
        />
      </StatStrip>

      {duplicates.map((s) => (
        <Alert key={s.id} variant="destructive" className="flex-row gap-3">
          <Icon name="alert" className="mt-0.5 shrink-0" />
          <div>
            <AlertTitle>Duplicate submission blocked</AlertTitle>
            <AlertDescription className="mt-0.5 text-foreground">
              {s.block!.detail}
            </AlertDescription>
          </div>
        </Alert>
      ))}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:max-w-xs">
          <Icon
            name="search"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            aria-label="Search submittals"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Candidate, job or client"
            className="pl-9"
          />
        </div>
        <div className="flex items-center gap-2 text-sm">
          <Label htmlFor="submittalsboard-status" className="text-muted-foreground">
            Status
          </Label>
          <Select value={status} onValueChange={(v) => setStatus(v as SubmittalStatus | 'all')}>
            <SelectTrigger id="submittalsboard-status" className="w-auto min-w-[9rem]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any</SelectItem>
              {STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {STATUS_LABEL[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <Label htmlFor="submittalsboard-client" className="text-muted-foreground">
            Client
          </Label>
          <Select value={client} onValueChange={(v) => setClient(v)}>
            <SelectTrigger id="submittalsboard-client" className="w-auto min-w-[9rem]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any</SelectItem>
              {clients.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p className="text-sm text-muted-foreground sm:ml-auto" aria-live="polite">
          <span className="font-semibold tabular-nums text-foreground">{rows.length}</span> of{' '}
          <span className="tabular-nums">{submittals.length}</span> submittals
        </p>
      </div>

      <Card asChild>
        <section aria-label="Submittals" className="overflow-x-auto">
          {rows.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              No submittals match.{' '}
              {filtered ? (
                <Button
                  variant="link"
                  className="min-h-target"
                  onClick={() => {
                    setQuery('');
                    setStatus('all');
                    setClient('all');
                  }}
                >
                  Clear filters
                </Button>
              ) : null}
            </div>
          ) : (
            <Table className="min-w-[820px]">
              <TableCaption className="sr-only">
                Submittals, people who need you first. Follow-up due means there has been no
                recorded decision for more than {FOLLOW_UP_BUSINESS_DAYS} business days.
              </TableCaption>
              <TableHeader>
                <TableRow className="border-b border-border text-left text-caption text-muted-foreground">
                  <TableHead scope="col" className="px-4 py-3 font-semibold">
                    Candidate
                  </TableHead>
                  <TableHead scope="col" className="px-3 py-3 font-semibold">
                    Job
                  </TableHead>
                  <TableHead scope="col" className="px-3 py-3 font-semibold">
                    Client and channel
                  </TableHead>
                  <TableHead scope="col" className="px-3 py-3 font-semibold">
                    Status
                  </TableHead>
                  <TableHead scope="col" className="px-3 py-3 text-right font-semibold">
                    Bill rate
                  </TableHead>
                  <TableHead scope="col" className="px-3 py-3 font-semibold">
                    Latest
                  </TableHead>
                  <TableHead scope="col" className="px-3 py-3 font-semibold">
                    Owner
                  </TableHead>
                  <TableHead scope="col" className="px-4 py-3">
                    <span className="sr-only">Record a reply</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((s) => {
                  const needsYou = NEEDS_YOU.includes(s.status);
                  const due = followUpDue(s, at);
                  const answered = replies.has(s);
                  const profile = candidateHref(s);
                  const withClient = ['client-reviewing', 'interview', 'offer'].includes(s.status);
                  return (
                    <TableRow key={s.id} className={cn((needsYou || answered) && 'bg-muted/40')}>
                      <th scope="row" className="whitespace-nowrap px-4 py-3 text-left font-medium">
                        {needsYou ? (
                          <Link
                            href="/recruiter/review"
                            className="inline-flex min-h-target items-center gap-1 underline decoration-border underline-offset-4 hover:decoration-foreground"
                          >
                            {s.candidate}
                            <span className="sr-only">, review and decide</span>
                          </Link>
                        ) : profile ? (
                          <Link
                            href={profile}
                            className="inline-flex min-h-target items-center underline decoration-border underline-offset-4 hover:decoration-foreground"
                          >
                            {s.candidate}
                          </Link>
                        ) : (
                          s.candidate
                        )}
                      </th>
                      <TableCell className="px-3 py-3">{s.job}</TableCell>
                      <TableCell className="px-3 py-3">
                        {s.client}
                        <span className="text-muted-foreground">, {s.channel}</span>
                      </TableCell>
                      <TableCell className="px-3 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={cn(
                              'whitespace-nowrap rounded-full px-2.5 py-0.5 text-caption font-semibold',
                              s.sendFailed ? 'bg-danger-soft text-danger' : STATUS_TONE[s.status],
                            )}
                          >
                            {statusLabelFor(s, STATUS_LABEL[s.status])}
                          </span>
                          {answered ? (
                            <Badge
                              variant="warning"
                              className="rounded-sm text-caption font-semibold"
                            >
                              Reply needs you
                            </Badge>
                          ) : null}
                          {deliveryNote(s.mailDelivery) ? (
                            <span
                              className={cn(
                                'block text-caption',
                                deliveryNote(s.mailDelivery)!.tone === 'danger'
                                  ? 'font-medium text-danger'
                                  : 'text-muted-foreground',
                              )}
                            >
                              {deliveryNote(s.mailDelivery)!.text}
                            </span>
                          ) : null}
                          {s.replyWaiting ? (
                            <span className="block text-caption font-medium text-foreground">
                              A reply or call is waiting on you. No chase until it is dealt with.
                            </span>
                          ) : null}
                          {due ? (
                            <Badge
                              variant="warning"
                              className="rounded-sm text-caption font-semibold"
                            >
                              Follow-up due
                            </Badge>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell
                        className={cn(
                          'px-3 py-3 text-right tabular-nums',
                          s.billRate === undefined && 'text-muted-foreground',
                        )}
                      >
                        {formatBillRate(s.billRate)}
                      </TableCell>
                      <TableCell className="px-3 py-3 text-muted-foreground">
                        {s.block?.kind === 'margin' ? s.block.detail : s.latest}
                        {s.status === 'client-passed' && s.passReason ? (
                          <span className="block text-foreground">
                            Why: {PASS_REASONS.find(([r]) => r === s.passReason)?.[1]}
                          </span>
                        ) : null}
                        {s.status === 'interview' && s.clientAvailability ? (
                          <span className="block text-foreground">
                            Times they offered: {s.clientAvailability}
                          </span>
                        ) : null}
                        {due ? (
                          <span className="block text-caption">
                            {s.replyBy
                              ? `Follow up: ${followUpText(s)}`
                              : `No recorded decision for ${clientSilence(s, at)} business days`}
                          </span>
                        ) : null}
                        {answered ? (
                          <span className="block font-medium text-foreground">
                            {replyStep(s)!.text}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell className="px-3 py-3">{s.owner}</TableCell>
                      <TableCell className="px-4 py-3 text-right">
                        <div className="flex flex-col items-end gap-2">
                          {api &&
                          (s.status === 'awaiting-approval' || s.status === 'client-reviewing') ? (
                            <SendFromInsyght
                              {...api}
                              submittalId={s.id}
                              candidate={s.candidate}
                              job={s.job}
                              client={s.client}
                            />
                          ) : null}
                          {api && withClient ? (
                            <LogDecision
                              {...api}
                              submittalId={s.id}
                              candidate={s.candidate}
                              client={s.client}
                            />
                          ) : null}
                          {api && askedQuestion(s) ? (
                            <AnswerClient
                              {...api}
                              submittalId={s.id}
                              candidate={s.candidate}
                              client={s.client}
                              question={s.latest}
                            />
                          ) : api && withClient ? (
                            <RecordReply
                              {...api}
                              submittalId={s.id}
                              candidate={s.candidate}
                              client={s.client}
                            />
                          ) : api && s.status === 'client-passed' && s.passReason === 'NOT_SAID' ? (
                            <AddPassReason {...api} submittalId={s.id} candidate={s.candidate} />
                          ) : null}
                          {api && s.submittedAt ? (
                            <SubmittalHistory {...api} submittalId={s.id} candidate={s.candidate} />
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </section>
      </Card>
      <p className="text-caption text-muted-foreground">
        Waiting for you and Blocked open Approvals. Every other name opens the person on that job.
        Answers from a shortlist link land here by themselves; record the ones that come by phone or
        email.
      </p>
    </div>
  );
}
