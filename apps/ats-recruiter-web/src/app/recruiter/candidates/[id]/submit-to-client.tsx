'use client';

import { useId, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { JobocateHttpError, createJobocateClient, type ClientRecord } from '@jobocate/api-sdk';

import { CHANNELS, marginNote, parseRate, submitError } from '../../../../lib/submittals/form';

/**
 * Puts this application in front of a client. It is saved waiting for approval in the Review
 * queue: nothing goes to the client from here, and a person approves it there.
 */
export function SubmitToClient({
  apiBase,
  tenantId,
  applicationId,
  clients,
  jobClientId,
}: {
  apiBase: string;
  tenantId: string;
  applicationId: string;
  clients: Pick<ClientRecord, 'id' | 'name' | 'channel'>[];
  /** The client this job is for, preselected. */
  jobClientId?: string | null;
}) {
  const router = useRouter();
  const ids = useId();
  const client = useMemo(
    () => createJobocateClient({ baseUrl: apiBase, getTenantId: () => tenantId }),
    [apiBase, tenantId],
  );
  const [clientId, setClientId] = useState(
    (clients.find((c) => c.id === jobClientId) ?? clients[0])?.id ?? '',
  );
  const [channel, setChannel] = useState<string>(CHANNELS[0]);
  const [bill, setBill] = useState('');
  const [pay, setPay] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [askConfirm, setAskConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const billRate = parseRate(bill);
  const payRate = parseRate(pay);
  const note = marginNote(
    typeof billRate === 'number' ? billRate : null,
    typeof payRate === 'number' ? payRate : null,
  );
  const invalid = billRate === 'invalid' || payRate === 'invalid';

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (invalid) {
      setError('Rates must be numbers above zero, like 95 or 92.50.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await client.submittals.create({
        applicationId,
        clientId: clientId || undefined,
        channel,
        billRate: billRate ?? undefined,
        payRate: payRate ?? undefined,
        confirmResubmit: confirm || undefined,
      });
      setDone(true);
      router.refresh();
    } catch (err) {
      const r =
        err instanceof JobocateHttpError ? submitError(err.status, err.body) : submitError(0, '');
      setError(r.message);
      if (r.needsResubmitConfirm) setAskConfirm(true);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <p role="status" className="rounded-lg bg-success-soft p-3 text-sm text-success">
        Saved for approval. It is waiting in the{' '}
        <a href="/recruiter/review" className="font-semibold underline">
          Review queue
        </a>
        ; nothing has gone to the client yet.
      </p>
    );
  }

  const field = 'mt-1 w-full rounded-md border border-border bg-card px-3 py-2 text-sm';
  return (
    <form onSubmit={submit} className="space-y-3" aria-labelledby="submit-to-client-title">
      <h3 id="submit-to-client-title" className="text-sm font-semibold">
        Submit to a client
      </h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <label htmlFor={`${ids}-client`} className="text-sm text-muted-foreground">
          Client
          <select
            id={`${ids}-client`}
            className={field}
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
          >
            {clients.length === 0 ? <option value="">No clients yet</option> : null}
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label htmlFor={`${ids}-channel`} className="text-sm text-muted-foreground">
          How it goes to the client
          <select
            id={`${ids}-channel`}
            className={field}
            value={channel}
            onChange={(e) => setChannel(e.target.value)}
          >
            {CHANNELS.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label htmlFor={`${ids}-bill`} className="text-sm text-muted-foreground">
          Bill rate ($/hr)
          <input
            id={`${ids}-bill`}
            className={field}
            inputMode="decimal"
            value={bill}
            onChange={(e) => setBill(e.target.value)}
            aria-invalid={billRate === 'invalid'}
          />
        </label>
        <label htmlFor={`${ids}-pay`} className="text-sm text-muted-foreground">
          Pay rate ($/hr)
          <input
            id={`${ids}-pay`}
            className={field}
            inputMode="decimal"
            value={pay}
            onChange={(e) => setPay(e.target.value)}
            aria-invalid={payRate === 'invalid'}
          />
        </label>
      </div>
      {note ? (
        <p
          className={
            note.tone === 'ok'
              ? 'text-sm text-muted-foreground'
              : note.tone === 'warn'
                ? 'text-sm text-warning'
                : 'text-sm text-danger'
          }
        >
          {note.text}
        </p>
      ) : null}
      {askConfirm ? (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={confirm}
            onChange={(e) => setConfirm(e.target.checked)}
          />
          I checked with the client and they want this person submitted again.
        </label>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={busy || note?.tone === 'danger'}
        className="rounded-full bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
      >
        {busy ? 'Saving…' : 'Save for approval'}
      </button>
    </form>
  );
}
