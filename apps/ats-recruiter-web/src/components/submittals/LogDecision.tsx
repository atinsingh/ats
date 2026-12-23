'use client';

import { useId, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { JobocateHttpError, createJobocateClient, type MailDecisionKind } from '@jobocate/api-sdk';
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

import { DECISION_LABEL, mailErrorText } from '../../lib/mail/mail';
import { passReasonProblem, type PassReason } from '../../lib/submittals/submittals';
import { PassReasonFields } from './PassReasonFields';
import type { ApiTarget } from './RecordReply';

type Mode = MailDecisionKind | 'CALL';

/**
 * IATS-273: one click to log a decision heard by phone or off-thread, or a call with no decision
 * yet (which holds any chase until it is resolved). Nothing is sent to anyone.
 */
export function LogDecision({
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
  const [mode, setMode] = useState<Mode | ''>('');
  const [channel, setChannel] = useState<'phone' | 'other'>('phone');
  const [reason, setReason] = useState<PassReason | ''>('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!mode) {
      setError('Choose what the client said, or log the call.');
      return;
    }
    if (mode === 'CALL' && !note.trim()) {
      setError('Write what was said on the call.');
      return;
    }
    if (mode === 'PASS') {
      const missing = passReasonProblem(reason, note);
      if (missing) {
        setError(missing);
        return;
      }
    }
    setBusy(true);
    setError(null);
    try {
      if (mode === 'CALL') {
        await api.submittals.logCall(submittalId, note.trim());
      } else {
        await api.submittals.logDecision(submittalId, {
          decision: mode,
          passReason: mode === 'PASS' && reason ? reason : undefined,
          note: note.trim() || undefined,
          channel,
        });
      }
      setOpen(false);
      setMode('');
      setReason('');
      setNote('');
      router.refresh();
    } catch (e) {
      setError(
        e instanceof JobocateHttpError
          ? mailErrorText(e.status, e.body)
          : 'It could not be saved. Try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  const options: [Mode, string][] = [
    ['INTERVIEW', DECISION_LABEL.INTERVIEW],
    ['PASS', DECISION_LABEL.PASS],
    ['QUESTION', DECISION_LABEL.QUESTION],
    ['CALL', 'We spoke, no decision yet'],
  ];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Log decision
          <span className="sr-only">
            {' '}
            from {client} about {candidate}
          </span>
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Log what {client} decided</DialogTitle>
          <DialogDescription>
            About {candidate}, for a decision by phone or outside the email thread. Nothing is sent.
          </DialogDescription>
        </DialogHeader>
        <fieldset className="flex flex-col">
          <legend className="sr-only">The decision</legend>
          {options.map(([value, label]) => (
            <label key={value} className="flex min-h-target items-center gap-2 text-sm">
              <input
                type="radio"
                name={`${id}-mode`}
                checked={mode === value}
                onChange={() => setMode(value)}
              />
              {label}
            </label>
          ))}
        </fieldset>
        {mode && mode !== 'CALL' ? (
          <fieldset className="flex gap-4">
            <legend className="text-sm font-medium">How did you hear?</legend>
            {(
              [
                ['phone', 'Phone'],
                ['other', 'Other'],
              ] as const
            ).map(([value, label]) => (
              <label key={value} className="flex min-h-target items-center gap-2 text-sm">
                <input
                  type="radio"
                  name={`${id}-channel`}
                  checked={channel === value}
                  onChange={() => setChannel(value)}
                />
                {label}
              </label>
            ))}
          </fieldset>
        ) : null}
        {mode === 'PASS' ? <PassReasonFields value={reason} onChange={setReason} /> : null}
        <label htmlFor={`${id}-note`} className="text-sm">
          {mode === 'PASS' && reason === 'FIT' ? 'What did not fit?' : 'Note'}
          <Textarea
            id={`${id}-note`}
            className="mt-1"
            rows={3}
            maxLength={280}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Their words"
          />
        </label>
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button onClick={save} disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
