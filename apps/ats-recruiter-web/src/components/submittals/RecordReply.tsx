'use client';

import { useId, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createJobocateClient, type SubmittalStatus } from '@jobocate/api-sdk';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Textarea,
} from '@jobocate/ui';

import { serviceMessage } from '../../lib/submittals/form';
import { passReasonProblem, type PassReason } from '../../lib/submittals/submittals';
import { PassReasonFields } from './PassReasonFields';

export type ApiTarget = { apiBase: string; tenantId: string };

const ANSWERS: [SubmittalStatus | '', string][] = [
  ['', 'Just a note, no decision yet'],
  ['INTERVIEW', 'Wants to interview'],
  ['OFFER', 'Wants to make an offer'],
  ['CLIENT_PASSED', 'Passed. This closes the submittal'],
];

/** For an answer that came by phone or email: the recruiter records what the client said. */
export function RecordReply({
  apiBase,
  tenantId,
  submittalId,
  candidate,
  client,
}: ApiTarget & { submittalId: string; candidate: string; client: string }) {
  const router = useRouter();
  const id = useId();
  const api = useMemo(
    () => createJobocateClient({ baseUrl: apiBase, getTenantId: () => tenantId }),
    [apiBase, tenantId],
  );
  const [open, setOpen] = useState(false);
  const [answer, setAnswer] = useState<SubmittalStatus | ''>('');
  const [reason, setReason] = useState<PassReason | ''>('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!answer && !note.trim()) {
      setError('Pick an answer or write a note.');
      return;
    }
    const passed = answer === 'CLIENT_PASSED';
    const missing = passed ? passReasonProblem(reason, note) : null;
    if (missing) {
      setError(missing);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.submittals.clientUpdate(submittalId, {
        status: answer || undefined,
        passReason: passed && reason ? reason : undefined,
        note: note.trim() || undefined,
      });
      setOpen(false);
      setAnswer('');
      setReason('');
      setNote('');
      router.refresh();
    } catch (e) {
      setError(serviceMessage(e, 'The reply could not be saved. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Record reply
          <span className="sr-only">
            {' '}
            from {client} about {candidate}
          </span>
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>What did {client} say?</DialogTitle>
          <DialogDescription>
            About {candidate}. Nothing is sent to anyone, and their stage does not move.
          </DialogDescription>
        </DialogHeader>
        <fieldset className="flex flex-col">
          <legend className="sr-only">The client&apos;s answer</legend>
          {ANSWERS.map(([value, label]) => (
            <label key={label} className="flex min-h-target items-center gap-2 text-sm">
              <input
                type="radio"
                name={`${id}-answer`}
                checked={answer === value}
                onChange={() => setAnswer(value)}
              />
              {label}
            </label>
          ))}
        </fieldset>
        {answer === 'CLIENT_PASSED' ? (
          <PassReasonFields value={reason} onChange={setReason} />
        ) : null}
        <label htmlFor={`${id}-note`} className="text-sm">
          {answer === 'CLIENT_PASSED' && reason === 'FIT' ? 'What did not fit?' : 'Note'}
          <Textarea
            id={`${id}-note`}
            className="mt-1"
            rows={3}
            maxLength={280}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Their words, or what they asked for"
          />
        </label>
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button onClick={save} disabled={busy}>
            {busy ? 'Saving…' : 'Save reply'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
