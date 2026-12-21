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

import { serviceMessage } from '../../lib/submittals/form';
import { passReasonProblem, type PassReason } from '../../lib/submittals/submittals';
import { PassReasonFields } from './PassReasonFields';
import type { ApiTarget } from './RecordReply';

/** For a pass that came without a reason: fill it in once the client has told you. */
export function AddPassReason({
  apiBase,
  tenantId,
  submittalId,
  candidate,
}: ApiTarget & { submittalId: string; candidate: string }) {
  const router = useRouter();
  const id = useId();
  const api = useMemo(
    () => createJobocateClient({ baseUrl: apiBase, getTenantId: () => tenantId }),
    [apiBase, tenantId],
  );
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<PassReason | ''>('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const missing = passReasonProblem(reason, note);
    if (missing || !reason) {
      setError(missing);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.submittals.passReason(submittalId, { reason, note: note.trim() || undefined });
      setOpen(false);
      router.refresh();
    } catch (e) {
      setError(serviceMessage(e, 'The reason could not be saved. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Add why<span className="sr-only"> they passed on {candidate}</span>
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Why did they pass on {candidate}?</DialogTitle>
          <DialogDescription>Only your firm sees this. Nothing is sent.</DialogDescription>
        </DialogHeader>
        <PassReasonFields value={reason} onChange={setReason} />
        <label htmlFor={`${id}-note`} className="text-sm">
          {reason === 'FIT' ? 'What did not fit?' : 'Note (replaces the latest note)'}
          <Textarea
            id={`${id}-note`}
            className="mt-1"
            rows={3}
            maxLength={280}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button onClick={save} disabled={busy}>
            {busy ? 'Saving…' : 'Save reason'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
