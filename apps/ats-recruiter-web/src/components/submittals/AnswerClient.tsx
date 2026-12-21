'use client';

import { useId, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createJobocateClient } from '@jobocate/api-sdk';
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

import { mailLink } from '../../lib/mail-link';
import { serviceMessage } from '../../lib/submittals/form';
import type { ApiTarget } from './RecordReply';

/** The client asked something on their shortlist link; the answer appears on that same link. */
export function AnswerClient({
  apiBase,
  tenantId,
  submittalId,
  candidate,
  client,
  question,
}: ApiTarget & { submittalId: string; candidate: string; client: string; question: string }) {
  const router = useRouter();
  const id = useId();
  const api = useMemo(
    () => createJobocateClient({ baseUrl: apiBase, getTenantId: () => tenantId }),
    [apiBase, tenantId],
  );
  const [open, setOpen] = useState(false);
  const [answer, setAnswer] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!answer.trim()) {
      setError('Write the answer first.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.submittals.answerClient(submittalId, answer.trim());
      setSaved(true);
    } catch (e) {
      setError(serviceMessage(e, 'The answer could not be saved. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  // The row drops this button once answered, so the page refreshes only after the email step.
  function change(next: boolean) {
    setOpen(next);
    if (!next && saved) router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger asChild>
        <Button size="sm">
          Answer
          <span className="sr-only">
            {' '}
            {client} about {candidate}
          </span>
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{saved ? 'Your answer is on their link' : `Answer ${client}`}</DialogTitle>
          <DialogDescription>
            {saved
              ? 'They are not notified. Send them a short email so they come back to it.'
              : question}
          </DialogDescription>
        </DialogHeader>
        {saved ? (
          <DialogFooter>
            <Button variant="secondary" onClick={() => change(false)}>
              Done
            </Button>
            <Button asChild>
              <a
                href={mailLink(
                  `Your question about ${candidate}`,
                  `Hi,\n\nYou asked about ${candidate}. ${answer.trim()}\n\nThe answer is also on the shortlist link I sent you, where you can ask for an interview or pass.`,
                )}
              >
                Write the email
              </a>
            </Button>
          </DialogFooter>
        ) : (
          <>
            <label htmlFor={`${id}-answer`} className="text-sm">
              Your answer about {candidate}
              <Textarea
                id={`${id}-answer`}
                className="mt-1"
                rows={4}
                maxLength={500}
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
              />
            </label>
            <p className="text-caption text-muted-foreground">
              It shows on the shortlist link they already have, exactly as written.
            </p>
            {error ? (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            ) : null}
            <DialogFooter>
              <Button onClick={save} disabled={busy}>
                {busy ? 'Saving…' : 'Show the answer'}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
