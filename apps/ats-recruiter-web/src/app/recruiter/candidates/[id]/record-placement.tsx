'use client';

import { useId, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createJobocateClient } from '@jobocate/api-sdk';
import { Button, Input } from '@jobocate/ui';

import { marginNote, parseRate, serviceMessage } from '../../../../lib/submittals/form';

/** Puts a hired contractor on the Placements list, so their end date and margin are watched. */
export function RecordPlacement({
  apiBase,
  tenantId,
  applicationId,
  billRate,
  payRate,
  clientId,
}: {
  apiBase: string;
  tenantId: string;
  applicationId: string;
  /** From the submittal the client accepted, when there is one. */
  billRate?: number | null;
  payRate?: number | null;
  /** The job's client, when there was no submittal to take it from. */
  clientId?: string;
}) {
  const router = useRouter();
  const ids = useId();
  const client = useMemo(
    () => createJobocateClient({ baseUrl: apiBase, getTenantId: () => tenantId }),
    [apiBase, tenantId],
  );
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [bill, setBill] = useState(billRate ? String(billRate) : '');
  const [pay, setPay] = useState(payRate ? String(payRate) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const b = parseRate(bill);
  const p = parseRate(pay);
  const note = marginNote(typeof b === 'number' ? b : null, typeof p === 'number' ? p : null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (typeof b !== 'number' || typeof p !== 'number') {
      setError('Both rates are needed, as numbers above zero like 95 or 92.50.');
      return;
    }
    if (end < start) {
      setError('The end date is before the start date.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await client.placements.create({
        applicationId,
        clientId,
        startDate: start,
        endDate: end,
        billRate: b,
        payRate: p,
      });
      router.refresh();
    } catch (err) {
      setError(serviceMessage(err, 'The placement could not be saved. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  const field = (
    label: string,
    value: string,
    set: (v: string) => void,
    props: React.ComponentProps<typeof Input>,
  ) => (
    <label htmlFor={`${ids}-${label}`} className="text-sm text-muted-foreground">
      {label}
      <Input
        id={`${ids}-${label}`}
        className="mt-1"
        required
        value={value}
        onChange={(e) => set(e.target.value)}
        {...props}
      />
    </label>
  );

  return (
    <form onSubmit={save} className="space-y-3" aria-labelledby={`${ids}-title`}>
      <h3 id={`${ids}-title`} className="text-sm font-semibold">
        Record the placement
      </h3>
      <p className="text-sm text-muted-foreground">
        For contract work. It then shows on Placements, with a warning before it ends.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {field('Start date', start, setStart, { type: 'date' })}
        {field('End date', end, setEnd, { type: 'date', min: start || undefined })}
        {field('Bill rate ($/hr)', bill, setBill, { inputMode: 'decimal' })}
        {field('Pay rate ($/hr)', pay, setPay, { inputMode: 'decimal' })}
      </div>
      {note ? (
        <p
          className={note.tone === 'ok' ? 'text-sm text-muted-foreground' : 'text-sm text-warning'}
        >
          {note.tone === 'warn' ? note.text.split(' It will')[0] : note.text}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={busy}>
        {busy ? 'Saving…' : 'Record placement'}
      </Button>
    </form>
  );
}
