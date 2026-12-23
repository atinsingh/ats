import Link from 'next/link';
import type { CandidateNameDisplay } from '@jobocate/api-sdk';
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

import { RecruiterShell } from '../../../../components/RecruiterShell';
import { AddContact } from '../../../../components/accounts/AddContact';
import { NameDisplaySetting } from '../../../../components/accounts/NameDisplaySetting';
import { WeeklyUpdate } from '../../../../components/accounts/WeeklyUpdate';
import { StepPanel } from '../../../../components/steps/StepPanel';
import {
  accountActions,
  accountTotals,
  contactSummaries,
  representativeAccount,
  ROLE_LABEL,
  sinceText,
  type AccountContact,
  type AccountOrder,
  type ActionTone,
} from '../../../../lib/accounts/account';
import { toAccountContacts, toAccountOrders } from '../../../../lib/accounts/live';
import { attention, CLIENT_STATUS_LABEL, type Client } from '../../../../lib/clients/clients';
import { toClientRows } from '../../../../lib/clients/live';
import { responsivenessText } from '../../../../lib/clients/responsiveness';
import { representativeClients } from '../../../../lib/clients/representative';
import { localDay } from '../../../../lib/interviews/interviews';
import { readRecruiterConfig } from '../../../../lib/recruiter-config';
import { loadStepsAbout } from '../../../../lib/steps/live';
import { idsToLookUp } from '../../../../lib/submittals/live';
import { recruiterClient } from '../../../../lib/submittals/names';
import { sentTo, weeklyUpdate } from '../../../../lib/updates/weekly';

export const dynamic = 'force-dynamic';

const TONE_DOT: Record<ActionTone, string> = {
  danger: 'bg-danger',
  warning: 'bg-warning',
  info: 'bg-info',
};
const TONE_WORD: Record<ActionTone, string> = { danger: 'Urgent', warning: 'Soon', info: 'FYI' };
const TONE_TEXT: Record<ActionTone, string> = {
  danger: 'text-danger',
  warning: 'text-warning',
  info: 'text-info',
};

const DAY = 86_400_000;

/** Representative firm setting until firm settings exist. */
const FIRM_TIME_ZONE = 'America/Toronto';

interface Loaded {
  client: Client;
  contacts: AccountContact[];
  orders: AccountOrder[];
  live: boolean;
  weekly: { draft: ReturnType<typeof weeklyUpdate>; failed: boolean };
  /** IATS-271 */
  nameDisplay: CandidateNameDisplay;
  responsiveness: string | null;
}

/** shortcut: names the 60 newest people sent; a client with more reads "and 5 more". */
const NAMES = 60;

/** The live account, or null when job-service can't be reached or has no such client. */
async function loadLive(id: string, now: Date): Promise<Loaded | null> {
  const cfg = await readRecruiterConfig();
  if (!cfg.jobServiceUrl) return null;
  try {
    const jobsApi = recruiterClient(cfg, cfg.jobServiceUrl);
    const [rec, contacts, jobs] = await Promise.all([
      jobsApi.clients.get(id),
      jobsApi.clients.contacts(id),
      jobsApi.jobs.listForRecruiter({ limit: 500 }),
    ]);
    let submittals: Awaited<ReturnType<typeof jobsApi.submittals.list>> = [];
    let placements: Awaited<ReturnType<typeof jobsApi.placements.list>> = [];
    let read = false;
    let responsiveness: string | null = null;
    if (cfg.applicationServiceUrl) {
      const appApi = recruiterClient(cfg, cfg.applicationServiceUrl);
      let quick: Awaited<ReturnType<typeof appApi.shortlists.responsiveness>> | null = null;
      [submittals, placements, quick] = await Promise.all([
        appApi.submittals.list({ limit: 500 }).then(
          (rows) => {
            read = true;
            return rows;
          },
          () => [],
        ),
        appApi.placements.list(500).catch(() => []),
        appApi.shortlists.responsiveness(id).catch(() => null),
      ]);
      responsiveness = quick ? responsivenessText(quick) : null;
    }
    const main = contacts
      .filter((c) => c.active)
      .sort((a, b) => Number(b.primary) - Number(a.primary))[0];
    // The list holds the newest orders only, so fetch any older one this client was sent people for.
    const known = new Set(jobs.map((j) => j.id));
    let missed = false;
    const older = await Promise.all(
      idsToLookUp(
        sentTo(id, jobs, submittals)
          .map((s) => s.jobId)
          .filter((j) => !known.has(j)),
        NAMES,
      ).map((j) =>
        jobsApi.jobs.get(j).catch(() => {
          missed = true;
          return null;
        }),
      ),
    );
    const allJobs = [...jobs, ...older.flatMap((j) => j ?? [])];
    const names = new Map<string, string>();
    if (cfg.candidateServiceUrl) {
      const people = recruiterClient(cfg, cfg.candidateServiceUrl).recruiterCandidates;
      await Promise.all(
        idsToLookUp(
          sentTo(id, allJobs, submittals).map((s) => s.candidateProfileId),
          NAMES,
        ).map(async (person) => {
          const c = await people.get(person).catch(() => null);
          if (c?.fullName) names.set(person, c.fullName);
        }),
      );
    }
    return {
      weekly: {
        draft:
          read && !missed
            ? weeklyUpdate({
                clientId: id,
                contact: main?.fullName,
                jobs: allJobs,
                submittals,
                names,
                now,
                nameDisplay: rec.candidateNameDisplay ?? null,
              })
            : null,
        failed: !read || missed,
      },
      // Fail closed: a client whose setting did not come back is treated as initials only.
      nameDisplay: rec.candidateNameDisplay ?? 'INITIALS',
      responsiveness,
      client: toClientRows([rec], cfg.recruiterUserId)[0]!,
      contacts: toAccountContacts(contacts),
      orders: toAccountOrders(id, jobs, contacts, submittals, placements, now),
      live: true,
    };
  } catch {
    return null;
  }
}

export default async function ClientAccountPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const now = new Date();
  const cfg = await readRecruiterConfig();
  const loaded: Loaded = (await loadLive(id, now)) ?? {
    client: representativeClients(now).find((c) => c.id === id) ?? representativeClients(now)[0]!,
    ...representativeAccount(now),
    live: false,
    weekly: { draft: null, failed: false },
    nameDisplay: 'FULL',
    responsiveness: null,
  };
  const { client, contacts, orders, live, weekly, nameDisplay, responsiveness } = loaded;
  const today = localDay(now, FIRM_TIME_ZONE);
  const steps = live ? await loadStepsAbout(cfg, 'CLIENT', id) : 'hidden';
  const people = contactSummaries(contacts, orders, now);
  const actions = accountActions(contacts, orders, now);
  const totals = accountTotals(orders);
  const name = new Map(contacts.map((c) => [c.id, c.fullName]));
  const flag = attention(client, now);

  return (
    <RecruiterShell
      title={client.name}
      subtitle={[
        CLIENT_STATUS_LABEL[client.status],
        client.channel,
        `Account owner: ${client.owner}`,
        flag,
      ]
        .filter(Boolean)
        .join(' · ')}
      actions={
        <Link href="/recruiter/clients" className="text-sm font-semibold hover:underline">
          All clients
        </Link>
      }
    >
      <div className="flex flex-col gap-5">
        {live ? null : (
          <p role="note" className="rounded-lg bg-info-soft px-4 py-3 text-sm text-info">
            Representative account. Contacts and orders are samples until job-service is connected.
          </p>
        )}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            ['Open orders', String(totals.openOrders), `${totals.withPic} with a named PIC`],
            ['Waiting on the client', String(totals.awaitingClient), 'submittals with no reply'],
            ['Placed', String(totals.placed), 'from these orders'],
            [
              'Orders filled',
              totals.fillRate === null ? '–' : `${Math.round(totals.fillRate * 100)}%`,
              'orders with at least one placement',
            ],
          ].map(([label, value, note]) => (
            <Card key={label} className="p-4">
              <p className="text-caption text-muted-foreground">{label}</p>
              <p className="mt-1 text-metric">{value}</p>
              <p className="text-caption text-muted-foreground">{note}</p>
            </Card>
          ))}
        </div>

        <StepPanel
          apiBase={cfg.browser.application}
          tenantId={cfg.tenantId}
          subjectType="CLIENT"
          subjectId={id}
          steps={steps}
          today={today}
        />
        <WeeklyUpdate
          key={weekly.draft?.body}
          apiBase={cfg.browser.application}
          tenantId={cfg.tenantId}
          clientId={id}
          to={
            contacts
              .filter((c) => c.active)
              .sort((a, b) => Number(b.primary) - Number(a.primary))[0]?.email ?? null
          }
          draft={weekly.draft}
          failed={weekly.failed}
          today={today}
          reminders={Array.isArray(steps) ? steps.filter((s) => !s.doneAt) : null}
          initialsOnly={nameDisplay !== 'FULL'}
        />

        {live ? (
          <NameDisplaySetting
            apiBase={cfg.browser.job}
            tenantId={cfg.tenantId}
            clientId={id}
            value={nameDisplay}
            responsiveness={responsiveness}
          />
        ) : null}

        <Card asChild>
          <section aria-labelledby="next-title" className="flex flex-col gap-3 p-5 sm:p-6">
            <h2 id="next-title" className="text-section-title">
              Do next on this account
            </h2>
            {actions.length ? (
              <ul className="divide-y divide-border">
                {actions.map((a) => (
                  <li key={a.id}>
                    <Link
                      href={a.href}
                      prefetch={false}
                      className="flex items-start gap-3 rounded-md py-3 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span
                        aria-hidden="true"
                        className={cn('mt-1.5 size-2 shrink-0 rounded-full', TONE_DOT[a.tone])}
                      />
                      <span className="min-w-0">
                        <span className="block font-medium">
                          <span
                            className={cn('mr-1.5 text-caption font-semibold', TONE_TEXT[a.tone])}
                          >
                            {TONE_WORD[a.tone]}
                          </span>
                          {a.title}
                        </span>
                        <span className="block text-caption text-muted-foreground">{a.why}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Nothing needs you on this account.</p>
            )}
          </section>
        </Card>

        <Card asChild>
          <section
            id="contacts"
            aria-labelledby="contacts-title"
            className="flex min-w-0 flex-col gap-3 p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="contacts-title" className="text-section-title">
                People at {client.name}
              </h2>
              <p className="text-caption text-muted-foreground">
                The PIC is the person who gave the order. Follow-up goes to them.
              </p>
            </div>
            <div
              className="overflow-x-auto"
              tabIndex={0}
              role="region"
              aria-label="Client contacts"
            >
              <Table className="min-w-[760px]">
                <TableCaption className="sr-only">
                  Contacts at {client.name}, the orders each gave and when you last spoke.
                </TableCaption>
                <TableHeader>
                  <TableRow className="text-left text-caption text-muted-foreground">
                    <TableHead scope="col" className="px-3 py-2">
                      Person
                    </TableHead>
                    <TableHead scope="col" className="px-3 py-2">
                      Role
                    </TableHead>
                    <TableHead scope="col" className="px-3 py-2 text-right">
                      Orders given
                    </TableHead>
                    <TableHead scope="col" className="px-3 py-2">
                      Last contact
                    </TableHead>
                    <TableHead scope="col" className="px-3 py-2">
                      Reach
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {people.map((c) => (
                    <TableRow
                      key={c.id}
                      id={`contact-${c.id}`}
                      className={cn(!c.active && 'text-muted-foreground')}
                    >
                      <th scope="row" className="px-3 py-2 text-left font-normal">
                        <span className="font-medium">{c.fullName}</span>
                        {c.primary ? (
                          <span className="ml-2 rounded bg-primary/10 px-1.5 py-0.5 text-caption font-semibold text-primary">
                            Main contact
                          </span>
                        ) : null}
                        {!c.active ? (
                          <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-caption">
                            No longer there
                          </span>
                        ) : null}
                        <span className="block text-caption text-muted-foreground">
                          {c.title ?? '–'}
                        </span>
                      </th>
                      <TableCell className="px-3 py-2">{ROLE_LABEL[c.role]}</TableCell>
                      <TableCell className="px-3 py-2 text-right tabular-nums">
                        {c.ordersGiven}
                        <span className="block text-caption text-muted-foreground">
                          {c.openOrders} open · {c.placed} placed
                        </span>
                      </TableCell>
                      <TableCell
                        className={cn(
                          'px-3 py-2',
                          c.active &&
                            c.openOrders > 0 &&
                            (c.daysSinceContact === null || c.daysSinceContact >= 7) &&
                            'font-semibold text-danger',
                        )}
                      >
                        {sinceText(c.daysSinceContact)}
                      </TableCell>
                      <TableCell className="px-3 py-2 text-sm">
                        {c.email ? (
                          <a
                            className="block underline-offset-4 hover:underline"
                            href={`mailto:${c.email}`}
                          >
                            {c.email}
                          </a>
                        ) : null}
                        {c.phone ? (
                          <a
                            className="block underline-offset-4 hover:underline"
                            href={`tel:${c.phone.replace(/[^0-9+]/g, '')}`}
                          >
                            {c.phone}
                          </a>
                        ) : null}
                        {!c.email && !c.phone ? '–' : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {live && cfg.browser.job ? (
              <AddContact apiBase={cfg.browser.job} tenantId={cfg.tenantId} clientId={id} />
            ) : null}
          </section>
        </Card>

        <Card asChild>
          <section
            aria-labelledby="orders-title"
            className="flex min-w-0 flex-col gap-3 p-5 sm:p-6"
          >
            <h2 id="orders-title" className="text-section-title">
              Orders from {client.name}
            </h2>
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Orders">
              <Table className="min-w-[760px]">
                <TableCaption className="sr-only">
                  Every order from this client, who gave it and how far it got.
                </TableCaption>
                <TableHeader>
                  <TableRow className="text-left text-caption text-muted-foreground">
                    <TableHead scope="col" className="px-3 py-2">
                      Order
                    </TableHead>
                    <TableHead scope="col" className="px-3 py-2">
                      Requested by
                    </TableHead>
                    <TableHead scope="col" className="px-3 py-2">
                      Recruiter
                    </TableHead>
                    <TableHead scope="col" className="px-3 py-2 text-right">
                      Open for
                    </TableHead>
                    <TableHead scope="col" className="px-3 py-2 text-right">
                      Submitted
                    </TableHead>
                    <TableHead scope="col" className="px-3 py-2 text-right">
                      Waiting on client
                    </TableHead>
                    <TableHead scope="col" className="px-3 py-2 text-right">
                      Placed
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {orders.map((o) => {
                    const age = Math.max(
                      0,
                      Math.floor((now.getTime() - Date.parse(o.openedAt)) / DAY),
                    );
                    const open = ['PUBLISHED', 'DRAFT', 'ON_HOLD'].includes(o.status);
                    return (
                      <TableRow key={o.id} className={cn(!open && 'text-muted-foreground')}>
                        <th scope="row" className="px-3 py-2 text-left font-normal">
                          <Link
                            href={live ? `/recruiter/jobs/${o.id}` : '/recruiter/jobs'}
                            prefetch={false}
                            className="font-medium underline-offset-4 hover:underline"
                          >
                            {o.title}
                          </Link>
                          {!open ? <span className="block text-caption">Closed</span> : null}
                        </th>
                        <TableCell className="px-3 py-2">
                          {o.picId ? (
                            (name.get(o.picId) ?? 'Unknown contact')
                          ) : (
                            <span className="font-semibold text-warning">Not recorded</span>
                          )}
                        </TableCell>
                        <TableCell className="px-3 py-2">{o.recruiter ?? '–'}</TableCell>
                        <TableCell className="px-3 py-2 text-right tabular-nums">
                          {open ? `${age} ${age === 1 ? 'day' : 'days'}` : '–'}
                        </TableCell>
                        <TableCell className="px-3 py-2 text-right tabular-nums">
                          {o.submitted}
                        </TableCell>
                        <TableCell className="px-3 py-2 text-right tabular-nums">
                          {o.awaitingClient}
                        </TableCell>
                        <TableCell className="px-3 py-2 text-right tabular-nums">
                          {o.placed}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </section>
        </Card>
      </div>
    </RecruiterShell>
  );
}
