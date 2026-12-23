'use client';

import { useMemo, useState } from 'react';
import {
  JobocateHttpError,
  createJobocateClient,
  type MailThread,
  type SubmittalDecision,
} from '@jobocate/api-sdk';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@jobocate/ui';

import { CHANNEL_LABEL, DECISION_LABEL, mailErrorText } from '../../lib/mail/mail';
import type { ApiTarget } from './RecordReply';
import { ThreadReply } from './ThreadReply';

/**
 * IATS-273: the mail threads of one submittal and every decision recorded on it. A recruiter can
 * mark a decision as a wrong match, which the audit export counts.
 */
export function SubmittalHistory({
  apiBase,
  tenantId,
  submittalId,
  candidate,
}: ApiTarget & { submittalId: string; candidate: string }) {
  const api = useMemo(
    () => createJobocateClient({ baseUrl: apiBase, getTenantId: () => tenantId }),
    [apiBase, tenantId],
  );
  const [threads, setThreads] = useState<MailThread[] | null>(null);
  const [decisions, setDecisions] = useState<SubmittalDecision[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    setError(null);
    try {
      const [t, d] = await Promise.all([
        api.submittals.threads(submittalId),
        api.submittals.decisions(submittalId),
      ]);
      setThreads(t);
      setDecisions(d);
    } catch (e) {
      setError(
        e instanceof JobocateHttpError
          ? mailErrorText(e.status, e.body)
          : 'It could not be loaded.',
      );
    }
  }

  async function wrongMatch(id: string) {
    if (!window.confirm('Mark this decision as matched to the wrong submittal?')) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await api.mail.wrongMatch(id);
      setDecisions((ds) => ds?.map((d) => (d.id === id ? updated : d)) ?? null);
    } catch (e) {
      setError(
        e instanceof JobocateHttpError ? mailErrorText(e.status, e.body) : 'It could not be saved.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog onOpenChange={(o) => (o ? void load() : undefined)}>
      <DialogTrigger asChild>
        <Button variant="link" size="sm">
          Mail and decisions<span className="sr-only"> for {candidate}</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Mail and decisions: {candidate}</DialogTitle>
          <DialogDescription>
            What was sent from Insyght, the replies, and each recorded decision.
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
        {threads === null && !error ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : null}
        <section aria-label="Decisions" className="flex flex-col gap-2 text-sm">
          <h3 className="font-semibold">Decisions</h3>
          {decisions?.length ? (
            <ul className="flex flex-col gap-2">
              {decisions.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {DECISION_LABEL[d.decision]} · {CHANNEL_LABEL[d.channel]} · recorded{' '}
                    {new Date(d.capturedAt).toLocaleString('en-GB')}
                    {d.wrongMatch ? <strong> · marked wrong match</strong> : null}
                  </span>
                  {!d.wrongMatch ? (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => wrongMatch(d.id)}
                    >
                      Wrong match
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : decisions ? (
            <p className="text-muted-foreground">No decision recorded yet.</p>
          ) : null}
        </section>
        {threads?.map((t) => (
          <section
            key={t.id}
            aria-label={`Thread with ${t.clientEmail}`}
            className="flex flex-col gap-2 text-sm"
          >
            <h3 className="font-semibold">
              {t.subject}{' '}
              <span className="font-normal text-muted-foreground">with {t.clientEmail}</span>
            </h3>
            <ol className="flex flex-col gap-2">
              {t.messages.map((m) => (
                <li key={m.id} className="rounded-md bg-muted p-2">
                  <p className="text-caption text-muted-foreground">
                    {m.direction === 'OUTBOUND' ? 'Sent' : 'Received'} · {m.fromAddress} ·{' '}
                    {new Date(m.at).toLocaleString('en-GB')}
                  </p>
                  <p className="whitespace-pre-wrap">
                    {m.bodyText ?? 'Text deleted after 90 days.'}
                  </p>
                </li>
              ))}
            </ol>
            <ThreadReply apiBase={apiBase} tenantId={tenantId} threadId={t.id} />
          </section>
        ))}
      </DialogContent>
    </Dialog>
  );
}
