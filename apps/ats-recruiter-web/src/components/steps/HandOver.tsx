'use client';

import { useId, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createJobocateClient } from '@jobocate/api-sdk';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  SimpleSelect,
} from '@jobocate/ui';

import type { Holder } from '../../lib/steps/steps';
import { serviceMessage } from '../../lib/submittals/form';
import type { ApiTarget } from '../submittals/RecordReply';

/** Moves every open step from one person to another, for time off or when someone leaves. */
export function HandOver({
  apiBase,
  tenantId,
  me,
  from,
  to,
}: ApiTarget & { me: string; from: Holder[]; to: { id: string; name: string }[] }) {
  const router = useRouter();
  const id = useId();
  const api = useMemo(
    () => createJobocateClient({ baseUrl: apiBase, getTenantId: () => tenantId }),
    [apiBase, tenantId],
  );
  const [open, setOpen] = useState(false);
  const [giver, setGiver] = useState(from.length === 1 ? from[0]!.userId : '');
  const [taker, setTaker] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [moved, setMoved] = useState<string | null>(null);
  const holder = from.find((h) => h.userId === giver);
  const takers = to.filter((t) => t.id !== giver);
  const label = (h: Holder) => `${h.userId === me ? 'Me' : h.name} (${h.openSteps} open)`;

  async function save() {
    if (!holder || !takers.some((t) => t.id === taker)) {
      setError('Choose who hands over and who takes them.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await api.nextSteps.handOver(giver, taker);
      setMoved(
        `${r.moved} next ${r.moved === 1 ? 'step' : 'steps'} moved to ${takers.find((t) => t.id === taker)!.name}.`,
      );
      router.refresh();
    } catch (e) {
      setError(serviceMessage(e, 'Nothing was moved. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setMoved(null);
        setError(null);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Hand over next steps
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Hand over next steps</DialogTitle>
          <DialogDescription>
            Every open step moves at once. Finished ones stay. Nobody is emailed, so tell them.
          </DialogDescription>
        </DialogHeader>
        {moved ? (
          <p role="status" className="text-sm font-medium">
            {moved}
          </p>
        ) : (
          <>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${id}-from`} className="text-sm">
                From
              </label>
              <SimpleSelect
                id={`${id}-from`}
                value={giver}
                onValueChange={setGiver}
                placeholder="Choose a person"
                options={from.map((h) => ({ value: h.userId, label: label(h) }))}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${id}-to`} className="text-sm">
                To
              </label>
              <SimpleSelect
                id={`${id}-to`}
                value={taker}
                onValueChange={setTaker}
                placeholder="Choose a person"
                options={takers.map((t) => ({ value: t.id, label: t.name }))}
              />
            </div>
            {error ? (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            ) : null}
          </>
        )}
        <DialogFooter>
          {moved ? (
            <Button onClick={() => setOpen(false)}>Close</Button>
          ) : (
            <Button onClick={save} disabled={busy}>
              {busy ? 'Moving…' : `Move ${holder ? `${holder.openSteps} ` : ''}steps`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
