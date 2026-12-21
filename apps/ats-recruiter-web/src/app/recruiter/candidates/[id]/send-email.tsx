'use client';

import { useMemo, useState } from 'react';
import { JobocateHttpError, createJobocateClient } from '@jobocate/api-sdk';

import {
  defaultSubject,
  m365ErrorText,
  subjectProblem,
  type ApprovedEmail,
} from '../../../../lib/m365/m365';

/** Approved candidate emails, each sent once from the recruiter's own Outlook mailbox (IATS-249). */
export function ApprovedEmails({
  apiBase,
  tenantId,
  emails,
  candidateEmail,
  jobTitle,
  connected,
}: {
  apiBase: string;
  tenantId: string;
  emails: ApprovedEmail[];
  candidateEmail: string | null;
  jobTitle: string | null;
  connected: boolean;
}) {
  const client = useMemo(
    () => createJobocateClient({ baseUrl: apiBase, getTenantId: () => tenantId }),
    [apiBase, tenantId],
  );
  if (emails.length === 0) return null;
  return (
    <section
      aria-labelledby="approved-emails"
      className="rounded-xl border border-border bg-card p-5 shadow-sm"
    >
      <h2 id="approved-emails" className="text-base font-semibold">
        Approved emails
      </h2>
      {!connected ? (
        <p className="mt-1 text-sm text-muted-foreground">
          <a className="text-primary underline" href="/recruiter/settings/m365">
            Connect your Microsoft 365 mailbox
          </a>{' '}
          to send these from Outlook.
        </p>
      ) : null}
      <ul className="mt-3 space-y-4">
        {emails.map((e) => (
          <EmailRow
            key={e.id}
            email={e}
            client={client}
            to={candidateEmail ?? ''}
            jobTitle={jobTitle}
            connected={connected}
          />
        ))}
      </ul>
    </section>
  );
}

function EmailRow({
  email,
  client,
  to: initialTo,
  jobTitle,
  connected,
}: {
  email: ApprovedEmail;
  client: ReturnType<typeof createJobocateClient>;
  to: string;
  jobTitle: string | null;
  connected: boolean;
}) {
  const [to, setTo] = useState(initialTo);
  const [subject, setSubject] = useState(defaultSubject(email.kind, jobTitle));
  const [sent, setSent] = useState(email.sent);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const id = `email-${email.id}`;

  async function send() {
    const p =
      subjectProblem(subject) ??
      (/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(to.trim()) ? null : "Enter the candidate's email.");
    setProblem(p);
    if (p) return;
    setBusy(true);
    try {
      await client.m365.send(email.id, to.trim(), subject.trim());
      setSent(true);
    } catch (err) {
      setProblem(
        err instanceof JobocateHttpError
          ? m365ErrorText(err.status, err.body)
          : 'Something went wrong. Try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="rounded-lg bg-background p-3 text-sm">
      <p className="whitespace-pre-wrap">{email.text}</p>
      {sent ? (
        <p className="mt-2 text-caption text-success">Sent from your mailbox.</p>
      ) : connected ? (
        <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <label className="text-caption text-muted-foreground" htmlFor={`${id}-to`}>
            To
            <input
              id={`${id}-to`}
              type="email"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="mt-1 w-full rounded-md border border-border bg-card px-2 py-1.5 text-sm text-foreground"
            />
          </label>
          <label className="text-caption text-muted-foreground" htmlFor={`${id}-subject`}>
            Subject
            <input
              id={`${id}-subject`}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="mt-1 w-full rounded-md border border-border bg-card px-2 py-1.5 text-sm text-foreground"
            />
          </label>
          <button
            type="button"
            onClick={send}
            disabled={busy}
            className="rounded-full bg-primary px-4 py-1.5 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
          >
            {busy ? 'Sending…' : 'Send from Outlook'}
          </button>
        </div>
      ) : null}
      {problem ? (
        <p role="alert" className="mt-2 text-caption text-danger">
          {problem}
        </p>
      ) : null}
    </li>
  );
}
