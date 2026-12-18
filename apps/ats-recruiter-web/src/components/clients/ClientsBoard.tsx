'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import {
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
  CLIENT_STATUS_LABEL,
  MSA_WARNING_DAYS,
  QUIET_DAYS,
  attention,
  channelsOf,
  clientTotals,
  filterClients,
  formatLastContact,
  formatMoney,
  sortClients,
  type Client,
  type ClientStatus,
} from '../../lib/clients/clients';

const STATUS_TONE: Record<ClientStatus, string> = {
  active: 'bg-success-soft text-success',
  dormant: 'bg-muted text-muted-foreground',
  prospect: 'bg-info-soft text-info',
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

export function ClientsBoard({
  clients,
  now,
  representative,
  revenueNote,
}: {
  clients: Client[];
  /** ISO time the page was rendered, so server and client agree on ages. */
  now: string;
  representative: boolean;
  /** How revenue was worked out, when it is an estimate. */
  revenueNote?: string;
}) {
  const at = useMemo(() => new Date(now), [now]);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<ClientStatus | 'all'>('all');
  const [owner, setOwner] = useState<'all' | 'me'>('all');
  const [channel, setChannel] = useState('all');

  const totals = useMemo(() => clientTotals(clients, at), [clients, at]);
  const channels = useMemo(() => channelsOf(clients), [clients]);
  const rows = useMemo(
    () => sortClients(filterClients(clients, { query, status, owner, channel }), at),
    [clients, query, status, owner, channel, at],
  );
  const filtered = query.trim() !== '' || status !== 'all' || owner !== 'all' || channel !== 'all';

  return (
    <div className="flex flex-col gap-4">
      {representative ? (
        <p role="note" className="rounded-lg bg-info-soft px-4 py-3 text-sm text-info">
          Representative data. The client service could not be reached, so these companies are
          samples. Nothing is sent from this page.
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Clients" value={String(totals.clients)} note={`${totals.active} active`} />
        <Stat label="Open jobs" value={String(totals.openJobs)} />
        <Stat
          label="Revenue, last 12 months"
          value={formatMoney(totals.revenue12m)}
          note={totals.revenue12m === null ? 'Starts with placements' : revenueNote}
        />
        <Stat
          label="Need attention"
          value={String(totals.needsAttention)}
          note="MSA ending or gone quiet"
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:max-w-xs">
          <Icon
            name="search"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            aria-label="Search clients"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Client or owner"
            className="pl-9"
          />
        </div>
        <div className="flex items-center gap-2 text-sm">
          <Label htmlFor="clientsboard-status" className="text-muted-foreground">
            Status
          </Label>
          <Select value={status} onValueChange={(v) => setStatus(v as ClientStatus | 'all')}>
            <SelectTrigger id="clientsboard-status" className="w-auto min-w-[9rem]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any</SelectItem>
              {(Object.keys(CLIENT_STATUS_LABEL) as ClientStatus[]).map((s) => (
                <SelectItem key={s} value={s}>
                  {CLIENT_STATUS_LABEL[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <Label htmlFor="clientsboard-owner" className="text-muted-foreground">
            Owner
          </Label>
          <Select value={owner} onValueChange={(v) => setOwner(v as 'all' | 'me')}>
            <SelectTrigger id="clientsboard-owner" className="w-auto min-w-[9rem]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Anyone</SelectItem>
              <SelectItem value="me">Me</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <Label htmlFor="clientsboard-submits-through" className="text-muted-foreground">
            Submits through
          </Label>
          <Select value={channel} onValueChange={(v) => setChannel(v)}>
            <SelectTrigger id="clientsboard-submits-through" className="w-auto min-w-[9rem]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any</SelectItem>
              {channels.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p className="text-sm text-muted-foreground sm:ml-auto" aria-live="polite">
          <span className="font-semibold tabular-nums text-foreground">{rows.length}</span> of{' '}
          <span className="tabular-nums">{clients.length}</span> clients
        </p>
      </div>

      <Card asChild>
        <section aria-label="Clients" className="overflow-x-auto">
          {rows.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              No clients match.{' '}
              {filtered ? (
                <Button
                  variant="link"
                  className="min-h-target"
                  onClick={() => {
                    setQuery('');
                    setStatus('all');
                    setOwner('all');
                    setChannel('all');
                  }}
                >
                  Clear filters
                </Button>
              ) : null}
            </div>
          ) : (
            <Table className="min-w-[820px]">
              <TableCaption className="sr-only">
                Clients, those needing attention first: an MSA ending within {MSA_WARNING_DAYS}{' '}
                days, or an active client with no contact for {QUIET_DAYS} or more days.
              </TableCaption>
              <TableHeader>
                <TableRow className="border-b border-border text-left text-caption text-muted-foreground">
                  <TableHead scope="col" className="px-4 py-3 font-semibold">
                    Client
                  </TableHead>
                  <TableHead scope="col" className="px-3 py-3 font-semibold">
                    Status
                  </TableHead>
                  <TableHead scope="col" className="px-3 py-3 text-right font-semibold">
                    Open jobs
                  </TableHead>
                  <TableHead scope="col" className="px-3 py-3 text-right font-semibold">
                    {revenueNote ? 'Est. revenue, 12 months' : 'Revenue, 12 months'}
                  </TableHead>
                  <TableHead scope="col" className="px-3 py-3 font-semibold">
                    Submits through
                  </TableHead>
                  <TableHead scope="col" className="px-3 py-3 font-semibold">
                    Owner
                  </TableHead>
                  <TableHead scope="col" className="px-4 py-3 font-semibold">
                    Last contact
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((c) => {
                  const flag = attention(c, at);
                  return (
                    <TableRow key={c.id}>
                      <th scope="row" className="whitespace-nowrap px-4 py-3 text-left font-medium">
                        <Link
                          href={`/recruiter/clients/${encodeURIComponent(c.id)}`}
                          prefetch={false}
                          className="underline-offset-4 hover:underline"
                        >
                          {c.name}
                        </Link>
                      </th>
                      <TableCell className="px-3 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={cn(
                              'rounded-sm px-2 py-0.5 text-caption font-semibold',
                              STATUS_TONE[c.status],
                            )}
                          >
                            {CLIENT_STATUS_LABEL[c.status]}
                          </span>
                          {flag ? (
                            <Badge
                              variant="warning"
                              className="rounded-sm text-caption font-semibold"
                            >
                              {flag}
                            </Badge>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell
                        className={cn(
                          'px-3 py-3 text-right tabular-nums',
                          !c.openJobs && 'text-muted-foreground',
                        )}
                      >
                        {c.openJobs}
                      </TableCell>
                      <TableCell
                        className={cn(
                          'px-3 py-3 text-right tabular-nums',
                          c.revenue12m === undefined && 'text-muted-foreground',
                        )}
                      >
                        {formatMoney(c.revenue12m)}
                      </TableCell>
                      <TableCell className="px-3 py-3">{c.channel}</TableCell>
                      <TableCell
                        className={cn(
                          'px-3 py-3',
                          c.owner === 'Unassigned' && 'text-muted-foreground',
                        )}
                      >
                        {c.owner}
                      </TableCell>
                      <TableCell className="px-4 py-3 text-muted-foreground">
                        {formatLastContact(c.lastContactAt, at)}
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
        Ownership follows your territory rules, so two desks never pitch the same client. Unassigned
        clients can be claimed by any desk in their territory.
      </p>
    </div>
  );
}
