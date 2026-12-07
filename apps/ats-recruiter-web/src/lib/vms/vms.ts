import type { UpsertVmsOrderInput, VmsOrder, VmsSystem } from '@jobocate/api-sdk';

/**
 * VMS requisitions (IATS-247). Pure helpers for the VMS orders screen and its add form.
 * Unit-tested (test/vms.test.ts).
 */

export const VMS_NAME: Record<VmsSystem, string> = {
  BEELINE: 'Beeline',
  FIELDGLASS: 'SAP Fieldglass',
  VECTORVMS: 'VectorVMS',
};

/** Whole hours, then days, to a due time; "Past due" once it has passed. */
export function dueText(dueAt: string | null | undefined, now: Date): string {
  if (!dueAt) return 'No due date';
  const ms = Date.parse(dueAt) - now.getTime();
  if (Number.isNaN(ms)) return 'No due date';
  if (ms < 0) return 'Past due';
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 1) return 'Due within the hour';
  if (hours < 48) return `Due in ${hours} hour${hours === 1 ? '' : 's'}`;
  return `Due in ${Math.floor(hours / 24)} days`;
}

export function slotsText(o: Pick<VmsOrder, 'submitted' | 'submittalLimit' | 'slotsLeft'>): string {
  if (o.submittalLimit == null) return `${o.submitted} submitted, no limit`;
  return `${o.submitted} of ${o.submittalLimit} submitted`;
}

export type OrderTone = 'danger' | 'warning' | 'ok';

export function orderTone(o: Pick<VmsOrder, 'pastDue' | 'dueSoon' | 'slotsLeft' | 'status'>): OrderTone {
  if (o.status === 'CLOSED' || o.pastDue || o.slotsLeft === 0) return 'danger';
  if (o.dueSoon) return 'warning';
  return 'ok';
}

export type FormErrors = Partial<Record<'vms' | 'program' | 'externalId' | 'title' | 'billRateMax' | 'submittalLimit' | 'positions' | 'dueAt', string>>;

const num = (v: string) => (v.trim() === '' ? undefined : Number(v));

/** Form fields to the API body, or the errors to show. A local due time becomes an ISO instant. */
export function orderFromForm(f: Record<string, string>): { input?: UpsertVmsOrderInput; errors: FormErrors } {
  const errors: FormErrors = {};
  const vms = (f.vms ?? '').toUpperCase();
  if (!(vms in VMS_NAME)) errors.vms = 'Pick the VMS.';
  const program = (f.program ?? '').trim();
  if (!program) errors.program = 'Name the client program.';
  const externalId = (f.externalId ?? '').trim();
  if (!externalId) errors.externalId = 'Give the requisition id from the VMS.';
  const title = (f.title ?? '').trim();
  if (!title) errors.title = 'Give the requisition title.';
  const cap = num(f.billRateMax ?? '');
  if (cap !== undefined && (!Number.isFinite(cap) || cap < 0)) errors.billRateMax = 'Use a rate of 0 or more.';
  const limit = num(f.submittalLimit ?? '');
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) errors.submittalLimit = 'Use a whole number, 1 or more.';
  const positions = num(f.positions ?? '');
  if (positions !== undefined && (!Number.isInteger(positions) || positions < 1)) errors.positions = 'Use a whole number, 1 or more.';
  let dueAt: string | undefined;
  if ((f.dueAt ?? '').trim()) {
    const d = new Date(f.dueAt!);
    if (Number.isNaN(d.getTime())) errors.dueAt = 'Use a valid date and time.';
    else dueAt = d.toISOString();
  }
  if (Object.keys(errors).length) return { errors };
  const input: UpsertVmsOrderInput = { vms: vms as VmsSystem, program, externalId, title };
  if ((f.jobId ?? '').trim()) input.jobId = f.jobId!.trim();
  if (cap !== undefined) input.billRateMax = cap;
  if (limit !== undefined) input.submittalLimit = limit;
  if (positions !== undefined) input.positions = positions;
  if (dueAt) input.dueAt = dueAt;
  return { input, errors };
}
