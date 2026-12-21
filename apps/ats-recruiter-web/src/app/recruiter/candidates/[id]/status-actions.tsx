'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { JobocateHttpError, createJobocateClient } from '@jobocate/api-sdk';

import { ALLOWED_NEXT } from '../../../../lib/candidates/transitions';
import { Alert, Button, Input } from '@jobocate/ui';

export function ApplicationStatusActions({
  apiBase,
  tenantId,
  applicationId,
  current,
  suggested,
}: {
  apiBase: string;
  tenantId: string;
  applicationId: string;
  current: string;
  /** The move the client's answer points to. Only highlighted: a person still makes it. */
  suggested?: string;
}) {
  const router = useRouter();
  const client = useMemo(
    () => createJobocateClient({ baseUrl: apiBase, getTenantId: () => tenantId }),
    [apiBase, tenantId],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  async function transition(next: string) {
    setBusy(true);
    setError(null);
    try {
      await client.recruiterApplications.transition(applicationId, {
        to: next,
        rejectionReason: next === 'REJECTED' ? reason : undefined,
      });
      router.refresh();
    } catch (e) {
      setError(e instanceof JobocateHttpError ? e.body || e.message : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const next = ALLOWED_NEXT[current] ?? [];

  if (next.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        No further transitions allowed from <code>{current}</code>.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold">Move to</p>
      <div className="flex flex-wrap gap-2">
        {next.map((n) => (
          <Button
            key={n}
            size="sm"
            variant={n === suggested && n !== 'REJECTED' ? 'default' : 'outline'}
            disabled={busy}
            onClick={() => transition(n)}
            className={
              n === 'REJECTED'
                ? 'border-danger/30 bg-danger-soft text-danger hover:bg-danger-soft/80'
                : undefined
            }
          >
            {n.replaceAll('_', ' ').toLowerCase()}
          </Button>
        ))}
      </div>
      {next.includes('REJECTED') ? (
        <Input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Optional rejection reason"
          className="w-full"
        />
      ) : null}
      {error ? <Alert variant="destructive">{error}</Alert> : null}
    </div>
  );
}
