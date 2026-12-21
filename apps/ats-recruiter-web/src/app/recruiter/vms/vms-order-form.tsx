'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { JobocateHttpError, createJobocateClient } from '@jobocate/api-sdk';

import { VMS_NAME, orderFromForm, type FormErrors } from '../../../lib/vms/vms';

function useClient(apiBase: string, tenantId: string) {
  return useMemo(
    () => createJobocateClient({ baseUrl: apiBase, getTenantId: () => tenantId }),
    [apiBase, tenantId],
  );
}

const FIELD = 'mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm';

/** Add a requisition released on a VMS, or update one with the same VMS, program and id. */
export function VmsOrderForm({
  apiBase,
  tenantId,
  jobs,
}: {
  apiBase: string;
  tenantId: string;
  jobs: { id: string; title: string }[];
}) {
  const router = useRouter();
  const client = useClient(apiBase, tenantId);
  const [errors, setErrors] = useState<FormErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fields = Object.fromEntries(
      Array.from(new FormData(form).entries()).map(([k, v]) => [k, String(v)]),
    );
    const { input, errors: found } = orderFromForm(fields);
    setErrors(found);
    setFailure(null);
    if (!input) return;
    setBusy(true);
    try {
      await client.vmsOrders.upsert(input);
      form.reset();
      router.refresh();
    } catch (err) {
      setFailure(
        err instanceof JobocateHttpError
          ? 'Could not save the order. Try again.'
          : (err as Error).message,
      );
    } finally {
      setBusy(false);
    }
  }

  const err = (k: keyof FormErrors) =>
    errors[k] ? (
      <p id={`vms-${k}-error`} className="mt-1 text-caption text-danger">
        {errors[k]}
      </p>
    ) : null;
  const described = (k: keyof FormErrors) =>
    errors[k] ? { 'aria-invalid': true, 'aria-describedby': `vms-${k}-error` } : {};

  return (
    <section aria-labelledby="vms-add" className="rounded-xl bg-card p-5 shadow-card">
      <h2 id="vms-add" className="text-base font-semibold">
        Add a VMS order
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Copy the requisition from the VMS. The rate cap and submittal limit are checked on every new
        submittal to the linked job.
      </p>
      <form onSubmit={submit} noValidate className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="text-sm">
          VMS
          <select name="vms" className={FIELD} defaultValue="" {...described('vms')}>
            <option value="" disabled>
              Pick one
            </option>
            {Object.entries(VMS_NAME).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          {err('vms')}
        </label>
        <label className="text-sm">
          Client program
          <input
            name="program"
            className={FIELD}
            placeholder="Acme Bank contingent workforce"
            {...described('program')}
          />
          {err('program')}
        </label>
        <label className="text-sm">
          Requisition id
          <input name="externalId" className={FIELD} {...described('externalId')} />
          {err('externalId')}
        </label>
        <label className="text-sm">
          Title
          <input name="title" className={FIELD} {...described('title')} />
          {err('title')}
        </label>
        <label className="text-sm">
          Submit by (your time)
          <input name="dueAt" type="datetime-local" className={FIELD} {...described('dueAt')} />
          {err('dueAt')}
        </label>
        <label className="text-sm">
          Bill rate cap per hour
          <input
            name="billRateMax"
            inputMode="decimal"
            className={FIELD}
            {...described('billRateMax')}
          />
          {err('billRateMax')}
        </label>
        <label className="text-sm">
          Submittal limit
          <input
            name="submittalLimit"
            inputMode="numeric"
            className={FIELD}
            {...described('submittalLimit')}
          />
          {err('submittalLimit')}
        </label>
        <label className="text-sm">
          Positions
          <input
            name="positions"
            inputMode="numeric"
            className={FIELD}
            {...described('positions')}
          />
          {err('positions')}
        </label>
        <label className="text-sm sm:col-span-2">
          Linked job
          <select name="jobId" className={FIELD} defaultValue="">
            <option value="">Not linked yet</option>
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.title}
              </option>
            ))}
          </select>
        </label>
        <div className="sm:col-span-2">
          {failure ? (
            <p role="alert" className="mb-2 text-sm text-danger">
              {failure}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={busy}
            className="rounded-full bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
          >
            {busy ? 'Saving…' : 'Save order'}
          </button>
        </div>
      </form>
    </section>
  );
}

/** Close an order so no more submittals go to it. */
export function CloseOrderButton({
  apiBase,
  tenantId,
  id,
}: {
  apiBase: string;
  tenantId: string;
  id: string;
}) {
  const router = useRouter();
  const client = useClient(apiBase, tenantId);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function close() {
    setBusy(true);
    setFailed(false);
    try {
      await client.vmsOrders.close(id);
      router.refresh();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        onClick={close}
        disabled={busy}
        className="rounded-md border border-border px-3 py-1 text-sm hover:bg-muted disabled:opacity-60"
      >
        {busy ? 'Closing…' : 'Close'}
      </button>
      {failed ? (
        <p role="alert" className="mt-1 text-caption text-danger">
          Could not close. Try again.
        </p>
      ) : null}
    </>
  );
}
