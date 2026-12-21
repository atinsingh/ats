'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { JobocateHttpError, createJobocateClient } from '@jobocate/api-sdk';
import {
  Alert,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
  Card,
} from '@jobocate/ui';

type Status =
  | { kind: 'idle' }
  | { kind: 'busy'; verb: string }
  | { kind: 'error'; message: string };

export function JobActions({
  apiBase,
  tenantId,
  jobId,
  status,
}: {
  apiBase: string;
  tenantId: string;
  jobId: string;
  status: 'DRAFT' | 'PUBLISHED' | 'CLOSED' | 'ARCHIVED';
}) {
  const router = useRouter();
  const client = useMemo(
    () => createJobocateClient({ baseUrl: apiBase, getTenantId: () => tenantId }),
    [apiBase, tenantId],
  );
  const [s, setS] = useState<Status>({ kind: 'idle' });

  async function run<T>(verb: string, fn: () => Promise<T>) {
    setS({ kind: 'busy', verb });
    try {
      await fn();
      router.refresh();
      setS({ kind: 'idle' });
    } catch (e) {
      setS({
        kind: 'error',
        message: e instanceof JobocateHttpError ? e.body || e.message : (e as Error).message,
      });
    }
  }

  const busy = s.kind === 'busy';
  return (
    <Card className="space-y-3 p-5">
      <h2 className="text-base font-semibold">Actions</h2>
      {s.kind === 'error' ? <Alert variant="destructive">{s.message}</Alert> : null}
      <div className="flex flex-wrap gap-2">
        {status === 'DRAFT' ? (
          <Button disabled={busy} onClick={() => run('publish', () => client.jobs.publish(jobId))}>
            {s.kind === 'busy' && s.verb === 'publish' ? 'Publishing…' : 'Publish'}
          </Button>
        ) : null}
        {status === 'PUBLISHED' ? (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => run('unpublish', () => client.jobs.unpublish(jobId))}
          >
            {s.kind === 'busy' && s.verb === 'unpublish' ? 'Working…' : 'Unpublish'}
          </Button>
        ) : null}
        {status !== 'CLOSED' && status !== 'ARCHIVED' ? (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" disabled={busy}>
                {s.kind === 'busy' && s.verb === 'close' ? 'Closing…' : 'Close'}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Close this job?</AlertDialogTitle>
                <AlertDialogDescription>
                  Public search will no longer surface it.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Keep it open</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => void run('close', () => client.jobs.close(jobId))}
                >
                  Close job
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        ) : null}
        <Button
          variant="outline"
          disabled={busy}
          onClick={async () => {
            setS({ kind: 'busy', verb: 'clone' });
            try {
              const created = await client.jobs.clone(jobId);
              router.push(`/recruiter/jobs/${created.id}`);
            } catch (e) {
              setS({
                kind: 'error',
                message:
                  e instanceof JobocateHttpError ? e.body || e.message : (e as Error).message,
              });
            }
          }}
        >
          {s.kind === 'busy' && s.verb === 'clone' ? 'Cloning…' : 'Clone'}
        </Button>
      </div>
    </Card>
  );
}
