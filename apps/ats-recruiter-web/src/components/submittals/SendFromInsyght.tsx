'use client';

import { useId, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  JobocateHttpError,
  createJobocateClient,
  type SubmittalMailPreview,
} from '@jobocate/api-sdk';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Input,
  Textarea,
} from '@jobocate/ui';

import {
  defaultMailSubject,
  mailDraftProblem,
  mailErrorText,
  type SubmittalMailDraft,
} from '../../lib/mail/mail';
import type { ApiTarget } from './RecordReply';

/**
 * IATS-273: send a submittal from the agency's own reply subdomain. The server renders the
 * preview; nothing goes out until the recruiter presses "Approve and send" on it.
 */
export function SendFromInsyght({
  apiBase,
  tenantId,
  submittalId,
  candidate,
  job,
  client,
}: ApiTarget & { submittalId: string; candidate: string; job: string; client: string }) {
  const router = useRouter();
  const id = useId();
  const api = useMemo(
    () => createJobocateClient({ baseUrl: apiBase, getTenantId: () => tenantId }),
    [apiBase, tenantId],
  );
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<SubmittalMailDraft>({
    toEmail: '',
    toName: '',
    subject: defaultMailSubject(candidate, job),
    body: '',
    attachCv: true,
  });
  const [preview, setPreview] = useState<SubmittalMailPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const set = (patch: Partial<SubmittalMailDraft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    // Any change means the preview no longer shows what would go out.
    setPreview(null);
  };

  async function call(action: () => Promise<void>, fallback: string) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof JobocateHttpError ? mailErrorText(e.status, e.body) : fallback);
    } finally {
      setBusy(false);
    }
  }

  const request = () => ({
    toEmail: draft.toEmail.trim(),
    toName: draft.toName.trim(),
    subject: draft.subject.trim(),
    body: draft.body,
    attachCv: draft.attachCv,
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) {
          setPreview(null);
          setError(null);
          if (sent) router.refresh();
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Send from Insyght
          <span className="sr-only">
            {' '}
            {candidate} to {client}
          </span>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            Send {candidate} to {client}
          </DialogTitle>
          <DialogDescription>
            From your address on your agency&apos;s domain. Replies come back into Insyght. You see
            exactly what goes out before it is sent.
          </DialogDescription>
        </DialogHeader>
        {sent ? (
          <p role="status" className="text-sm text-success">
            Sent. Replies to it will appear under Replies.
          </p>
        ) : preview ? (
          <section aria-label="Preview" className="flex flex-col gap-2 text-sm">
            <dl className="grid grid-cols-[6rem_1fr] gap-x-2 gap-y-1">
              <dt className="text-muted-foreground">From</dt>
              <dd className="break-all">{preview.from}</dd>
              <dt className="text-muted-foreground">To</dt>
              <dd className="break-all">{preview.to}</dd>
              <dt className="text-muted-foreground">Replies to</dt>
              <dd className="break-all">{preview.replyTo}</dd>
              <dt className="text-muted-foreground">Subject</dt>
              <dd>{preview.subject}</dd>
              <dt className="text-muted-foreground">Attached</dt>
              <dd>
                {preview.attachment
                  ? `${preview.attachment.filename} (${Math.ceil(preview.attachment.sizeBytes / 1024)} KB)`
                  : 'No CV'}
              </dd>
              <dt className="text-muted-foreground">Copy to</dt>
              <dd className="break-all">{preview.copyTo}</dd>
            </dl>
            <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-md bg-muted p-3 font-sans">
              {preview.body}
            </pre>
          </section>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label htmlFor={`${id}-to`} className="text-sm">
                Client email
                <Input
                  id={`${id}-to`}
                  type="email"
                  className="mt-1"
                  value={draft.toEmail}
                  onChange={(e) => set({ toEmail: e.target.value })}
                />
              </label>
              <label htmlFor={`${id}-name`} className="text-sm">
                Client name
                <Input
                  id={`${id}-name`}
                  className="mt-1"
                  value={draft.toName}
                  maxLength={120}
                  onChange={(e) => set({ toName: e.target.value })}
                />
              </label>
            </div>
            <label htmlFor={`${id}-subject`} className="text-sm">
              Subject
              <Input
                id={`${id}-subject`}
                className="mt-1"
                value={draft.subject}
                maxLength={200}
                onChange={(e) => set({ subject: e.target.value })}
              />
            </label>
            <label htmlFor={`${id}-body`} className="text-sm">
              Message
              <Textarea
                id={`${id}-body`}
                className="mt-1"
                rows={8}
                value={draft.body}
                onChange={(e) => set({ body: e.target.value })}
              />
            </label>
            <label className="flex min-h-target items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={draft.attachCv}
                onChange={(e) => set({ attachCv: e.target.checked })}
              />
              Attach their CV
            </label>
          </div>
        )}
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          {sent ? null : preview ? (
            <>
              <Button variant="outline" disabled={busy} onClick={() => setPreview(null)}>
                Edit
              </Button>
              <Button
                disabled={busy}
                onClick={() =>
                  call(async () => {
                    await api.submittals.sendMail(submittalId, request());
                    setSent(true);
                  }, 'It could not be sent. Nothing went out. Try again.')
                }
              >
                {busy ? 'Sending…' : 'Approve and send'}
              </Button>
            </>
          ) : (
            <Button
              disabled={busy}
              onClick={() => {
                const bad = mailDraftProblem(draft);
                if (bad) {
                  setError(bad);
                  return;
                }
                void call(async () => {
                  setPreview(await api.submittals.previewMail(submittalId, request()));
                }, 'The preview could not be made. Try again.');
              }}
            >
              {busy ? 'Preparing…' : 'Preview'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
