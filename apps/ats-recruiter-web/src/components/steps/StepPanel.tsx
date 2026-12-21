'use client';

import { useId, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createJobocateClient, type NextStepSubject } from '@jobocate/api-sdk';
import { Button, Card, Input } from '@jobocate/ui';

import type { Loaded } from '../../lib/steps/live';
import { MAX_STEP, stepProblem, type StepRow } from '../../lib/steps/steps';
import { serviceMessage } from '../../lib/submittals/form';
import type { ApiTarget } from '../submittals/RecordReply';
import { DatePick } from './DatePick';
import { StepList } from './StepList';

/** What happens next with one candidate or client, and by when. */
export function StepPanel({
  apiBase,
  tenantId,
  subjectType,
  subjectId,
  steps,
  today,
}: ApiTarget & {
  subjectType: NextStepSubject;
  subjectId: string;
  steps: Loaded<StepRow[]>;
  today: string;
}) {
  const router = useRouter();
  const id = useId();
  const api = useMemo(
    () => createJobocateClient({ baseUrl: apiBase, getTenantId: () => tenantId }),
    [apiBase, tenantId],
  );
  const [body, setBody] = useState('');
  const [day, setDay] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (steps === 'hidden') return null;
  const rows = steps === 'failed' ? [] : steps;
  const done = rows.filter((s) => s.doneAt);

  return (
    <Card asChild>
      <section aria-labelledby={`${id}-title`} className="flex flex-col gap-4 p-5">
        <h2 id={`${id}-title`} className="text-base font-semibold">
          Next step
        </h2>
        {steps === 'failed' ? (
          <p className="text-sm text-warning">
            The next steps could not be read just now. Reload to try again.
          </p>
        ) : null}
        <StepList
          apiBase={apiBase}
          tenantId={tenantId}
          steps={rows.filter((s) => !s.doneAt)}
          today={today}
        />
        <form
          className="flex flex-col gap-3"
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            const missing = stepProblem(body, day, today);
            setError(missing);
            if (missing) return;
            setBusy(true);
            try {
              await api.nextSteps.add({ subjectType, subjectId, body: body.trim(), dueOn: day });
              setBody('');
              setDay('');
              router.refresh();
            } catch (err) {
              setError(serviceMessage(err, 'The next step could not be saved. Try again.'));
            } finally {
              setBusy(false);
            }
          }}
        >
          <label htmlFor={`${id}-body`} className="text-sm">
            What happens next?
            <Input
              id={`${id}-body`}
              className="mt-1"
              maxLength={MAX_STEP}
              value={body}
              placeholder="Call about the start date"
              onChange={(e) => setBody(e.target.value)}
            />
          </label>
          <DatePick today={today} label="By when" value={day} onChange={setDay} disabled={busy} />
          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
          <Button type="submit" size="sm" className="self-start" disabled={busy}>
            {busy ? 'Saving…' : 'Save next step'}
          </Button>
        </form>
        {done.length ? (
          <details className="text-sm">
            <summary className="min-h-target cursor-pointer content-center">
              Finished ({done.length})
            </summary>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">
              {done.map((s) => (
                <li key={s.id}>
                  {s.body}, finished by {s.owner === 'You' ? 'you' : s.owner}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>
    </Card>
  );
}
