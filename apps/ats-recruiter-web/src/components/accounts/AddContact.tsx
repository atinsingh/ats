'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { JobocateHttpError, createJobocateClient, type ContactRole } from '@jobocate/api-sdk';
import { Button, Checkbox, Input, Label } from '@jobocate/ui';

import { ROLE_LABEL } from '../../lib/accounts/account';

/** Add a person at the client. They can then be named as the PIC on any of its orders. */
export function AddContact({
  apiBase,
  tenantId,
  clientId,
}: {
  apiBase: string;
  tenantId: string;
  clientId: string;
}) {
  const router = useRouter();
  const client = useMemo(
    () => createJobocateClient({ baseUrl: apiBase, getTenantId: () => tenantId }),
    [apiBase, tenantId],
  );
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    fullName: '',
    title: '',
    email: '',
    phone: '',
    role: 'HIRING_MANAGER' as ContactRole,
    primary: false,
  });
  const set =
    (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setForm((f) => ({ ...f, [k]: e.target.value }));

  if (!open) {
    return (
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        Add a contact
      </Button>
    );
  }
  return (
    <form
      className="grid gap-3 rounded-lg bg-muted p-4 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await client.clients.addContact(clientId, {
            fullName: form.fullName,
            title: form.title || undefined,
            email: form.email || undefined,
            phone: form.phone || undefined,
            role: form.role,
            primary: form.primary,
          });
          setOpen(false);
          router.refresh();
        } catch (err) {
          setError(
            err instanceof JobocateHttpError ? err.message : 'The contact could not be saved.',
          );
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="flex flex-col gap-1">
        <Label htmlFor="ct-name">Name</Label>
        <Input id="ct-name" required value={form.fullName} onChange={set('fullName')} />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="ct-title">Title</Label>
        <Input id="ct-title" value={form.title} onChange={set('title')} />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="ct-email">Work email</Label>
        <Input id="ct-email" type="email" value={form.email} onChange={set('email')} />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="ct-phone">Phone</Label>
        <Input id="ct-phone" type="tel" value={form.phone} onChange={set('phone')} />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="ct-role">Role</Label>
        <select
          id="ct-role"
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
          value={form.role}
          onChange={set('role')}
        >
          {(Object.keys(ROLE_LABEL) as ContactRole[]).map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]}
            </option>
          ))}
        </select>
      </div>
      <label className="flex items-center gap-2 self-end text-sm">
        <Checkbox
          checked={form.primary}
          onCheckedChange={(v) => setForm((f) => ({ ...f, primary: v === true }))}
        />
        Main contact for this account
      </label>
      <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
        <Button type="submit" disabled={busy || !form.fullName.trim()}>
          {busy ? 'Saving…' : 'Save contact'}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        {error ? (
          <span role="alert" className="text-sm text-danger">
            {error}
          </span>
        ) : null}
      </div>
    </form>
  );
}
