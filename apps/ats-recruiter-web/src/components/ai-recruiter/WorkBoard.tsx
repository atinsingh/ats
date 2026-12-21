'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Button, Card } from '@jobocate/ui';

import {
  callQuestions,
  chase,
  debrief,
  held,
  notShown,
  orderQuestions,
  outreach,
  quotes,
  shown,
} from '../../lib/ai-recruiter/draft';
import type { Chase, Found, OrderWork } from '../../lib/ai-recruiter/live';
import { mailLink } from '../../lib/mail-link';
import { addOutcome, type AddOutcome } from '../../lib/vault/add-to-job';
import { trustText, yearsText } from '../../lib/vault/vault';
import { AddPassReason } from '../submittals/AddPassReason';

const SHOWN = 3;
const skipKey = (jobId: string, candidateId: string) => `${jobId}:${candidateId}`;

export function WorkBoard({
  apiBase,
  tenantId,
  userId,
  orders,
  chases,
}: {
  apiBase: string;
  tenantId: string;
  userId: string;
  orders: OrderWork[];
  chases: Chase[];
}) {
  // shortcut: skips live in this browser, move them to the server when desks share orders.
  const store = `ai-recruiter-skips:${tenantId}:${userId}`;
  const [skips, setSkips] = useState<ReadonlySet<string> | null>(null);
  useEffect(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(store) ?? '[]');
      setSkips(new Set(Array.isArray(saved) ? saved.map(String) : []));
    } catch {
      setSkips(new Set());
    }
  }, [store]);
  function save(next: Set<string>) {
    setSkips(next);
    try {
      localStorage.setItem(store, JSON.stringify([...next]));
    } catch {
      // Storage is off: the skip lasts until the page closes.
    }
  }

  const clients = [
    ...new Map(
      orders.flatMap((o) => (o.clientId && o.clientName ? [[o.clientId, o.clientName]] : [])) as [
        string,
        string,
      ][],
    ),
  ];
  const asking = orders.filter((o) => o.asks.length);
  const unclear = orders.flatMap((o) => (o.unclear ? [{ ...o, unclear: o.unclear }] : []));
  const finding = orders.filter((o) => o.order.skills.length);
  return (
    <div className="flex flex-col gap-10">
      {chases.length ? (
        <section aria-labelledby="chase" className="flex flex-col gap-3">
          <h2 id="chase" className="text-section-title">
            Clients to chase
          </h2>
          {chases.map(({ submittal: s, contact }) => {
            const mail = chase(s, contact?.name);
            return (
              <Card key={s.id} className="flex flex-wrap items-center justify-between gap-3 p-5">
                <p className="text-sm">
                  <span className="font-semibold">{s.client}</span> has not answered on{' '}
                  {s.candidate} for {s.job}.
                </p>
                <Button asChild variant="outline">
                  <a href={mailLink(mail.subject, mail.body, contact?.email ?? '')}>
                    Write the email
                    <span className="sr-only">
                      {' '}
                      to {s.client} about {s.candidate}
                    </span>
                  </a>
                </Button>
              </Card>
            );
          })}
        </section>
      ) : null}

      {unclear.length ? (
        <section aria-labelledby="unclear" className="flex flex-col gap-3">
          <h2 id="unclear" className="text-section-title">
            Passes without a reason
          </h2>
          {unclear.map((o) => {
            const mail = debrief(o.order.title, o.contact?.name);
            return (
              <Card
                key={o.jobId}
                className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 p-5"
              >
                <div className="min-w-0 flex-1 basis-80 text-sm">
                  <p>
                    <span className="font-semibold">{o.clientName ?? 'The client'}</span> passed on
                    the last {o.unclear.count} people for{' '}
                    <Link
                      href={`/recruiter/jobs/${o.jobId}`}
                      className="font-semibold underline underline-offset-4"
                    >
                      {o.order.title}
                    </Link>{' '}
                    without saying why. Talk to them before you send another.
                  </p>
                  <ul className="mt-2 divide-y divide-border">
                    {o.unclear.people.map((p) => (
                      <li key={p.id} className="flex items-center justify-between gap-3 py-2">
                        {p.name}
                        <AddPassReason
                          apiBase={apiBase}
                          tenantId={tenantId}
                          submittalId={p.id}
                          candidate={p.name}
                        />
                      </li>
                    ))}
                  </ul>
                </div>
                <Button asChild variant="outline">
                  <a href={mailLink(mail.subject, mail.body, o.contact?.email ?? '')}>
                    Ask for a call<span className="sr-only"> about {o.order.title}</span>
                  </a>
                </Button>
              </Card>
            );
          })}
        </section>
      ) : null}

      <section aria-labelledby="call" className="flex flex-col gap-4">
        <h2 id="call" className="text-section-title">
          People to call
        </h2>
        {finding.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No open order lists its must-have skills yet, so there is nothing to look for.
          </p>
        ) : null}
        {finding.map((o) => {
          const open = o.found.filter(
            (p) => !skips?.has(skipKey(o.jobId, p.fit.candidateProfileId)),
          );
          const skipped = o.found.length - open.length;
          return (
            <Card key={o.jobId} asChild>
              <section aria-labelledby={`order-${o.jobId}`} className="p-5 sm:p-6">
                <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
                  <h3 id={`order-${o.jobId}`} className="text-heading">
                    <Link href={`/recruiter/jobs/${o.jobId}`} className="hover:underline">
                      {o.order.title}
                    </Link>
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    {[
                      o.clientName ?? 'No client set',
                      o.failed ? null : `${o.onOrder} already on it`,
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </p>
                </div>
                {o.failed ? (
                  <p className="mt-3 text-sm text-warning">
                    This order could not be checked just now. Reload to try again.
                  </p>
                ) : skips === null ? (
                  <p className="mt-3 text-sm text-muted-foreground">Loading…</p>
                ) : open.length === 0 ? (
                  <p className="mt-3 text-sm text-muted-foreground">
                    Nobody else in your database shows at least half the must-haves.{' '}
                    <Link
                      href={`/recruiter/talent?job=${o.jobId}`}
                      className="font-medium text-foreground underline underline-offset-4"
                    >
                      Build a search for {o.order.title}
                    </Link>
                  </p>
                ) : (
                  <ul className="mt-2 divide-y divide-border">
                    {open.slice(0, SHOWN).map((p) => (
                      <Person
                        key={p.fit.candidateProfileId}
                        work={o}
                        person={p}
                        api={{ apiBase, tenantId, userId }}
                        onSkip={() =>
                          save(new Set(skips).add(skipKey(o.jobId, p.fit.candidateProfileId)))
                        }
                      />
                    ))}
                  </ul>
                )}
                {skips && skipped ? (
                  <button
                    type="button"
                    className="mt-3 min-h-target text-sm underline underline-offset-4"
                    onClick={() =>
                      save(new Set([...skips].filter((k) => !k.startsWith(`${o.jobId}:`))))
                    }
                  >
                    Bring back {skipped} skipped
                    <span className="sr-only"> for {o.order.title}</span>
                  </button>
                ) : null}
              </section>
            </Card>
          );
        })}
      </section>

      {asking.length ? (
        <section aria-labelledby="ask" className="flex flex-col gap-3">
          <h2 id="ask" className="text-section-title">
            Questions for clients
          </h2>
          {asking.map((o) => {
            const mail = orderQuestions(o.order.title, o.asks, o.contact?.name);
            return (
              <Card
                key={o.jobId}
                className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 p-5"
              >
                <div className="min-w-0 flex-1 basis-80 text-sm">
                  <p className="font-semibold">
                    {o.order.title}
                    <span className="font-normal text-muted-foreground">
                      ,{' '}
                      {o.clientName ?? (
                        <Link
                          href={`/recruiter/jobs/${o.jobId}`}
                          className="underline underline-offset-4"
                        >
                          set its client<span className="sr-only"> for {o.order.title}</span>
                        </Link>
                      )}
                    </span>
                  </p>
                  <ul className="mt-2 list-disc space-y-1 pl-5">
                    {o.asks.map((a) => (
                      <li key={a}>{a}</li>
                    ))}
                  </ul>
                </div>
                <Button asChild variant="outline">
                  <a href={mailLink(mail.subject, mail.body, o.contact?.email ?? '')}>
                    Write the email<span className="sr-only"> about {o.order.title}</span>
                  </a>
                </Button>
              </Card>
            );
          })}
        </section>
      ) : null}

      {clients.length ? (
        <section aria-labelledby="weekly" className="flex flex-col gap-3">
          <h2 id="weekly" className="text-section-title">
            Weekly updates
          </h2>
          <p className="text-sm text-muted-foreground">
            Each is written from what happened on that client&apos;s orders, ready to check and
            send.
          </p>
          <ul className="flex flex-wrap gap-2">
            {clients.map(([id, name]) => (
              <li key={id}>
                <Button asChild variant="outline">
                  <Link href={`/recruiter/clients/${id}#weekly`}>
                    {name}
                    <span className="sr-only">: open the weekly update</span>
                  </Link>
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function Person({
  work,
  person: { fit, email, assignment },
  api,
  onSkip,
}: {
  work: OrderWork;
  person: Found;
  api: { apiBase: string; tenantId: string; userId: string };
  onSkip: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<AddOutcome | null>(null);
  const { order } = work;
  const missing = notShown(order, fit);
  const stop = held(fit);
  const mail = outreach(order, fit);
  const proof = quotes(fit).slice(0, 2);

  async function add() {
    setBusy(true);
    try {
      const res = await fetch(`${api.apiBase.replace(/\/$/, '')}/api/v1/applications`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Jobocate-Tenant-Id': api.tenantId,
          'X-Jobocate-User-Id': api.userId,
        },
        body: JSON.stringify({
          jobId: work.jobId,
          candidateProfileId: fit.candidateProfileId,
          source: 'IMPORT',
        }),
      });
      setOutcome(addOutcome(res.status, await res.text()));
    } catch {
      setOutcome(addOutcome(0, ''));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="grid gap-x-8 gap-y-4 py-5 last:pb-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_11rem]">
      <div className="min-w-0 text-sm">
        <Link
          href={`/recruiter/candidates/${fit.candidateProfileId}`}
          className="text-base font-semibold hover:underline"
        >
          {fit.fullName}
        </Link>
        <p className="mt-1">
          Resume mentions {shown(order, fit).length} of {order.skills.length} must-haves
          {yearsText(fit.years, order.minYears) ? `. ${yearsText(fit.years, order.minYears)}` : ''}.
          {missing.length ? ` Not mentioned: ${missing.join(', ')}.` : ''}
        </p>
        {proof.map((q) => (
          <p key={q} className="mt-1 break-words text-muted-foreground">
            “{q}”
          </p>
        ))}
        {assignment ? <p className="mt-1 text-muted-foreground">{assignment.label}</p> : null}
        {stop ? (
          <p className="mt-2 rounded-md bg-warning-soft px-3 py-2 text-warning">
            {trustText(fit.trustLevel).label}. Nothing is written for them: open the profile, check
            the resume, and write to them yourself if you are satisfied.
          </p>
        ) : null}
      </div>
      <div className="min-w-0 text-sm">
        <p className="font-medium">Ask on the call</p>
        <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">
          {callQuestions(order, fit).map((q) => (
            <li key={q}>{q}</li>
          ))}
        </ul>
      </div>
      <div className="flex flex-wrap items-start gap-2 lg:flex-col lg:items-stretch">
        {outcome?.kind === 'added' ? (
          <Link
            href={`/recruiter/candidates/${fit.candidateProfileId}?app=${outcome.applicationId}`}
            className="text-sm font-semibold underline underline-offset-4"
          >
            Added. Submit {fit.fullName.split(' ')[0]} to the client
          </Link>
        ) : (
          <>
            {stop ? null : (
              <Button asChild>
                <a href={mailLink(mail.subject, mail.body, email ?? '')}>
                  Write the email<span className="sr-only"> to {fit.fullName}</span>
                </a>
              </Button>
            )}
            <Button variant="outline" onClick={add} disabled={busy || outcome?.kind === 'already'}>
              {busy ? 'Adding…' : 'Add to this job'}
              <span className="sr-only">: {fit.fullName}</span>
            </Button>
            <Button variant="ghost" onClick={onSkip}>
              Skip<span className="sr-only"> {fit.fullName} for this order</span>
            </Button>
          </>
        )}
        {outcome && outcome.kind !== 'added' ? (
          <p role="status" className="text-sm">
            {outcome.message}
          </p>
        ) : null}
      </div>
    </li>
  );
}
