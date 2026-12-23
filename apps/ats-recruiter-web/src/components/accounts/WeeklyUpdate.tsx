'use client';

import { useId, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createJobocateClient } from '@jobocate/api-sdk';
import { Button, Card, Textarea } from '@jobocate/ui';

import { mailLink } from '../../lib/mail-link';
import { dueText, workdayIn } from '../../lib/steps/steps';
import { serviceMessage } from '../../lib/submittals/form';
import type { ApiTarget } from '../submittals/RecordReply';

const REMINDER = 'Send the weekly update';
/** Some mail apps cut a longer link off without saying so. */
const LONG_MAIL = 1800;

/** The weekly email to a client, ready to edit. The person sends it from their own mail app. */
export function WeeklyUpdate({
  apiBase,
  tenantId,
  clientId,
  to,
  draft,
  failed,
  today,
  reminders,
  initialsOnly = false,
}: ApiTarget & {
  clientId: string;
  to: string | null;
  draft: { subject: string; body: string } | null;
  failed: boolean;
  today: string;
  /** IATS-271: the client sees people by initials until they ask to interview. */
  initialsOnly?: boolean;
  /** Open next steps on this client, or null when this person cannot set one. */
  reminders: { body: string; dueOn: string }[] | null;
}) {
  const router = useRouter();
  const id = useId();
  const api = useMemo(
    () => createJobocateClient({ baseUrl: apiBase, getTenantId: () => tenantId }),
    [apiBase, tenantId],
  );
  const [body, setBody] = useState(draft?.body ?? '');
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!draft && !failed) return null;
  const set = reminders?.find((r) => r.body === REMINDER);
  const link = draft ? mailLink(draft.subject, body, to ?? '') : '';

  return (
    <Card asChild>
      <section
        id="weekly"
        aria-labelledby={`${id}-title`}
        className="flex flex-col gap-3 p-5 sm:p-6"
      >
        <h2 id={`${id}-title`} className="text-section-title">
          Weekly update
        </h2>
        {!draft ? (
          <p className="text-sm text-warning">
            This client&apos;s people could not be read just now, so nothing is drafted. Reload to
            try again.
          </p>
        ) : (
          <>
            <label htmlFor={`${id}-body`} className="text-sm text-muted-foreground">
              {initialsOnly
                ? 'Written from their orders. People they have not asked to interview are shortened to initials, as this client asked. It leaves out pay, rates and your notes. Read it before you send it.'
                : 'Written from their orders. It uses people’s full names and leaves out pay, rates and your notes. Read it before you send it.'}
            </label>
            <Textarea
              id={`${id}-body`}
              rows={Math.min(16, body.split('\n').length + 2)}
              value={body}
              onChange={(e) => {
                setBody(e.target.value);
                setCopied(null);
              }}
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button asChild>
                <a href={link}>Write the email</a>
              </Button>
              <Button
                variant="outline"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(body);
                    setCopied('yes');
                  } catch {
                    setCopied('no');
                  }
                }}
              >
                Copy the text
              </Button>
              {reminders && !set ? (
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setError(null);
                    try {
                      await api.nextSteps.add({
                        subjectType: 'CLIENT',
                        subjectId: clientId,
                        body: REMINDER,
                        dueOn: workdayIn(today, 7),
                      });
                      router.refresh();
                    } catch (e) {
                      setError(serviceMessage(e, 'The reminder could not be saved. Try again.'));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Remind me next week
                </Button>
              ) : null}
            </div>
            <p role="status" className="text-sm text-muted-foreground">
              {[
                copied === 'yes' ? 'Copied.' : '',
                copied === 'no'
                  ? 'Your browser did not allow copying. Select the text instead.'
                  : '',
                set ? `Next reminder: ${dueText(set.dueOn, today)}.` : '',
                link.length > LONG_MAIL
                  ? 'This is long, and some mail apps cut long messages off. Copying it is safer.'
                  : '',
              ]
                .filter(Boolean)
                .join(' ')}
            </p>
            {error ? (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            ) : null}
          </>
        )}
      </section>
    </Card>
  );
}
