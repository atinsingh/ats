'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { JobocateHttpError, createJobocateClient } from '@jobocate/api-sdk';

import {
  MAX_CALL_NOTES,
  callNoteRequest,
  callNotesError,
  type CallNoteView,
} from '../../../../lib/calls/call-notes';

/** Log a call: AI sorts the notes into a draft that waits in the Review queue for approval. */
export function CallNotes({
  apiBase,
  tenantId,
  candidateId,
  applicationId,
  jobId,
  notes,
}: {
  apiBase: string;
  tenantId: string;
  candidateId: string;
  applicationId: string | null;
  jobId: string | null;
  notes: CallNoteView[];
}) {
  const router = useRouter();
  const client = useMemo(
    () => createJobocateClient({ baseUrl: apiBase, getTenantId: () => tenantId }),
    [apiBase, tenantId],
  );
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const problem = callNotesError(text);
    setError(problem);
    if (problem) return;
    setBusy(true);
    try {
      const key =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : String(Date.now());
      await client.aiArtifacts.request(
        callNoteRequest(candidateId, text, { applicationId, jobId, key }),
      );
      setText('');
      setSent(true);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof JobocateHttpError
          ? 'Could not save the notes. Try again.'
          : (err as Error).message,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby="call-notes"
      className="rounded-xl border border-border bg-card p-5 shadow-sm"
    >
      <h2 id="call-notes" className="text-base font-semibold">
        Call notes
      </h2>
      <form onSubmit={submit} className="mt-3 space-y-2">
        <label htmlFor="call-notes-text" className="text-sm text-muted-foreground">
          Type or paste what was said. AI sorts it under headings such as availability and rate; you
          approve it in the Review queue before it is kept.
        </label>
        <textarea
          id="call-notes-text"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setSent(false);
          }}
          rows={5}
          maxLength={MAX_CALL_NOTES}
          className="w-full rounded-md border border-border bg-background p-2 text-sm"
          aria-invalid={!!error}
          aria-describedby={error ? 'call-notes-error' : undefined}
        />
        {error ? (
          <p id="call-notes-error" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
        {sent ? (
          <p role="status" className="text-sm text-success">
            Sent for sorting. Approve it in the Review queue.
          </p>
        ) : null}
        <button
          type="submit"
          disabled={busy}
          className="rounded-full bg-primary px-4 py-1.5 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
        >
          {busy ? 'Saving…' : 'Sort my notes'}
        </button>
      </form>
      {notes.length ? (
        <ul className="mt-4 space-y-3">
          {notes.map((n) => (
            <li key={n.id} className="rounded-lg bg-background p-3 text-sm">
              <p className="text-caption text-muted-foreground">
                {new Date(n.at).toLocaleString('en-US', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
                {n.state === 'waiting' ? ' · waiting for your approval' : ''}
              </p>
              <p className="mt-1 whitespace-pre-wrap text-foreground">{n.text}</p>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
