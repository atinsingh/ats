'use client';

import { useId, useMemo, useState } from 'react';
import { JobocateHttpError, createJobocateClient } from '@jobocate/api-sdk';
import { Button, Textarea } from '@jobocate/ui';

import { mailErrorText } from '../../lib/mail/mail';
import type { ApiTarget } from './RecordReply';

/** The recruiter's reply on a live submittal thread. It goes out from Insyght on the same thread. */
export function ThreadReply({ apiBase, tenantId, threadId }: ApiTarget & { threadId: string }) {
  const id = useId();
  const api = useMemo(
    () => createJobocateClient({ baseUrl: apiBase, getTenantId: () => tenantId }),
    [apiBase, tenantId],
  );
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState<string | null>(null);

  async function send() {
    if (!body.trim()) {
      setError('Write your reply first.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api.mail.reply(threadId, body);
      setSentAt(res.sentAt);
      setBody('');
    } catch (e) {
      setError(
        e instanceof JobocateHttpError
          ? mailErrorText(e.status, e.body)
          : 'It could not be sent. Nothing went out. Try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={`${id}-reply`} className="text-sm font-medium">
        Reply on this thread
        <Textarea
          id={`${id}-reply`}
          className="mt-1"
          rows={3}
          value={body}
          onChange={(e) => {
            setBody(e.target.value);
            setSentAt(null);
          }}
        />
      </label>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      {sentAt ? (
        <p role="status" className="text-sm text-success">
          Sent from Insyght.
        </p>
      ) : null}
      <div>
        <Button size="sm" onClick={send} disabled={busy}>
          {busy ? 'Sending…' : 'Send reply'}
        </Button>
      </div>
    </div>
  );
}
