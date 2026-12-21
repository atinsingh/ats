'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { JobocateHttpError, createJobocateClient } from '@jobocate/api-sdk';
import { Button, Card } from '@jobocate/ui';

export type PicOption = { id: string; label: string };

/**
 * Who gave this requisition: the client's person in charge (PIC). Picked from the client's
 * contacts, so follow-up and feedback always go to the right person (IATS-259).
 */
export function RequestedByPanel({
  apiBase,
  tenantId,
  jobId,
  clientId,
  clients,
  options,
  current,
  receivedAt,
}: {
  apiBase: string;
  tenantId: string;
  jobId: string;
  clientId: string | null;
  clients: PicOption[];
  options: PicOption[];
  current: { id: string; name: string; detail: string } | null;
  receivedAt: string | null;
}) {
  const router = useRouter();
  const client = useMemo(
    () => createJobocateClient({ baseUrl: apiBase, getTenantId: () => tenantId }),
    [apiBase, tenantId],
  );
  const [pick, setPick] = useState(current?.id ?? '');
  const [clientPick, setClientPick] = useState(clientId ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(write: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await write();
      router.refresh();
    } catch (e) {
      setError(e instanceof JobocateHttpError ? e.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  }

  const clientName = clients.find((c) => c.id === clientId)?.label;

  return (
    <Card asChild>
      <section id="pic" aria-labelledby="pic-title" className="flex flex-col gap-3 p-5">
        <h2 id="pic-title" className="text-base font-semibold">
          Client
        </h2>
        {/* Once a contact is recorded the client is settled; clear the contact to change it. */}
        {current || !clients.length ? (
          <p className="text-sm">{clientName ?? 'No client set'}</p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="client-select" className="sr-only">
              Client this job is for
            </label>
            <select
              id="client-select"
              className="h-10 min-w-56 rounded-md border border-input bg-background px-3 text-sm"
              value={clientPick}
              onChange={(e) => setClientPick(e.target.value)}
            >
              {clientId ? null : <option value="">Choose a client</option>}
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <Button
              size="sm"
              disabled={busy || !clientPick || clientPick === clientId}
              onClick={() => save(() => client.jobs.update(jobId, { organizationId: clientPick }))}
            >
              {clientId ? 'Change client' : 'Save client'}
            </Button>
          </div>
        )}
        <h3 className="text-sm font-semibold">Requested by</h3>
        {current ? (
          <p className="text-sm">
            <span className="font-medium">{current.name}</span>
            <span className="text-muted-foreground"> · {current.detail}</span>
            {receivedAt ? (
              <span className="block text-caption text-muted-foreground">
                Order received {new Date(receivedAt).toLocaleDateString('en-CA')}
              </span>
            ) : null}
          </p>
        ) : (
          <p className="text-sm text-warning">
            Nobody is recorded as the client contact who gave this order.
          </p>
        )}
        {options.length ? (
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="pic-select" className="sr-only">
              Client contact who gave this order
            </label>
            <select
              id="pic-select"
              className="h-10 min-w-56 rounded-md border border-input bg-background px-3 text-sm"
              value={pick}
              onChange={(e) => setPick(e.target.value)}
            >
              <option value="">{current ? 'Nobody recorded' : 'Choose a contact'}</option>
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
            <Button
              size="sm"
              disabled={busy || pick === (current?.id ?? '')}
              onClick={() => save(() => client.clients.setRequestedBy(jobId, pick || null))}
            >
              {current ? 'Change' : 'Save'}
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {clientId ? (
              <>
                Add the people you work with on the{' '}
                <a className="underline" href={`/recruiter/clients/${clientId}#contacts`}>
                  client&apos;s account page
                </a>
                , then pick one here.
              </>
            ) : (
              'Choose the client first, then the contact who gave this order.'
            )}
          </p>
        )}
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
      </section>
    </Card>
  );
}
