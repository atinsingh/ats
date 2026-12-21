'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createJobocateClient } from '@jobocate/api-sdk';
import { Button, cn } from '@jobocate/ui';

import { dueText, isLate, stepProblem, type StepRow } from '../../lib/steps/steps';
import { serviceMessage } from '../../lib/submittals/form';
import type { ApiTarget } from '../submittals/RecordReply';
import { DatePick } from './DatePick';

const href = (s: StepRow) =>
  `/recruiter/${s.subjectType === 'CLIENT' ? 'clients' : 'candidates'}/${s.subjectId}`;

/** Open steps with Done and Move. Finishing the wrong one can be undone. */
export function StepList({
  apiBase,
  tenantId,
  steps,
  today,
  linked = false,
}: ApiTarget & { steps: StepRow[]; today: string; linked?: boolean }) {
  const router = useRouter();
  const api = useMemo(
    () => createJobocateClient({ baseUrl: apiBase, getTenantId: () => tenantId }),
    [apiBase, tenantId],
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [day, setDay] = useState('');
  const [finished, setFinished] = useState<StepRow | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(id: string, work: () => Promise<unknown>, after: () => void) {
    setBusy(id);
    setError(null);
    try {
      await work();
      after();
      router.refresh();
    } catch (e) {
      setError(serviceMessage(e, 'That could not be saved. Try again.'));
    } finally {
      setBusy(null);
    }
  }

  const open = steps.filter((s) => s.id !== finished?.id);
  return (
    <div className="flex flex-col gap-2">
      <p role="status" className={cn('text-sm', !finished && 'sr-only')}>
        {finished ? (
          <>
            Done: {finished.body}{' '}
            <button
              type="button"
              className="min-h-target font-semibold underline underline-offset-4"
              disabled={busy !== null}
              onClick={() =>
                run(
                  finished.id,
                  () => api.nextSteps.reopen(finished.id),
                  () => setFinished(null),
                )
              }
            >
              Undo
            </button>
          </>
        ) : null}
      </p>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      {open.length ? (
        <ul className="divide-y divide-border">
          {open.map((s) => (
            <li key={s.id} className="flex flex-col gap-3 py-3">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <div className="min-w-0 flex-1 basis-60">
                  <p className="break-words font-medium">{s.body}</p>
                  <p className="text-caption text-muted-foreground">
                    <span className={cn(isLate(s.dueOn, today) && 'font-semibold text-danger')}>
                      {dueText(s.dueOn, today)}
                    </span>
                    {linked ? (
                      <>
                        {', '}
                        <Link href={href(s)} className="underline underline-offset-4">
                          {s.about ??
                            (s.subjectType === 'CLIENT' ? 'Open the client' : 'Open the profile')}
                        </Link>
                      </>
                    ) : s.owner ? (
                      `, ${s.owner}`
                    ) : null}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    disabled={busy !== null}
                    onClick={() =>
                      run(
                        s.id,
                        () => api.nextSteps.done(s.id),
                        () => setFinished(s),
                      )
                    }
                  >
                    Done<span className="sr-only">: {s.body}</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    aria-expanded={moving === s.id}
                    onClick={() => {
                      setMoving(moving === s.id ? null : s.id);
                      setDay('');
                      setError(null);
                    }}
                  >
                    Move<span className="sr-only"> the date: {s.body}</span>
                  </Button>
                </div>
              </div>
              {moving === s.id ? (
                <div className="flex flex-wrap items-center gap-2">
                  <DatePick
                    today={today}
                    label="Move to"
                    value={day}
                    onChange={setDay}
                    disabled={busy !== null}
                  />
                  <Button
                    size="sm"
                    disabled={busy !== null}
                    onClick={() => {
                      const missing = stepProblem(s.body, day, today);
                      if (missing) setError(missing);
                      else {
                        void run(
                          s.id,
                          () => api.nextSteps.move(s.id, day),
                          () => setMoving(null),
                        );
                      }
                    }}
                  >
                    Save date
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
