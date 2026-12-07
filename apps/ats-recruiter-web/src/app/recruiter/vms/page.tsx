import Link from 'next/link';
import type { Job, VmsOrder } from '@jobocate/api-sdk';

import { cn } from '@jobocate/ui';

import { RecruiterShell } from '../../../components/RecruiterShell';
import { recruiterClient } from '../../../lib/submittals/names';
import { readRecruiterConfig } from '../../../lib/recruiter-config';
import { VMS_NAME, dueText, orderTone, slotsText, type OrderTone } from '../../../lib/vms/vms';
import { VmsOrderForm, CloseOrderButton } from './vms-order-form';

export const dynamic = 'force-dynamic';

const TONE: Record<OrderTone, string> = {
  danger: 'bg-danger-soft text-danger',
  warning: 'bg-warning-soft text-warning',
  ok: 'bg-success-soft text-success',
};

const money = (n: number) => `$${n.toFixed(2)}/h`;

export default async function VmsOrdersPage() {
  // VMS requisitions (IATS-247). Entered by a recruiter for now; the live Beeline, Fieldglass
  // and VectorVMS connectors fill the same table once each firm's API access is in place.
  const cfg = await readRecruiterConfig();
  let orders: VmsOrder[] | null = null;
  if (cfg.applicationServiceUrl) {
    try {
      orders = await recruiterClient(cfg, cfg.applicationServiceUrl).vmsOrders.list();
    } catch {
      orders = null;
    }
  }
  let jobs: Job[] = [];
  if (cfg.jobServiceUrl) {
    try {
      jobs = await recruiterClient(cfg, cfg.jobServiceUrl).jobs.listForRecruiter({ limit: 100 });
    } catch {
      jobs = [];
    }
  }
  const jobTitle = new Map(jobs.map((j) => [j.id, j.title]));
  const now = new Date();

  return (
    <RecruiterShell
      hideNewJob
      title="VMS orders"
      subtitle="Requisitions from Beeline, SAP Fieldglass and VectorVMS, with the program's submit-by time, rate cap and submittal limit. A submittal that breaks a program rule is stopped before it reaches the client."
    >
      <div className="flex flex-col gap-6">
        {orders === null ? (
          <p role="alert" className="rounded-lg bg-danger-soft px-4 py-3 text-sm text-danger">
            The order service could not be reached. Try again in a minute.
          </p>
        ) : orders.length === 0 ? (
          <p className="rounded-xl bg-card p-5 text-sm text-muted-foreground shadow-card">
            No open VMS orders. Add one below when a requisition is released to you.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl bg-card shadow-card">
            <table className="w-full text-sm">
              <caption className="sr-only">Open VMS orders, due soonest first</caption>
              <thead className="text-left text-caption text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-3">Requisition</th>
                  <th scope="col" className="px-4 py-3">VMS and program</th>
                  <th scope="col" className="px-4 py-3">Submit by</th>
                  <th scope="col" className="px-4 py-3">Submittals</th>
                  <th scope="col" className="px-4 py-3">Rate cap</th>
                  <th scope="col" className="px-4 py-3">Job</th>
                  <th scope="col" className="px-4 py-3"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id} className="border-t border-border align-top">
                    <td className="px-4 py-3">
                      <p className="font-medium">{o.title}</p>
                      <p className="text-caption text-muted-foreground">{o.externalId}</p>
                    </td>
                    <td className="px-4 py-3">
                      {VMS_NAME[o.vms]}
                      <p className="text-caption text-muted-foreground">{o.program}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span className={cn('rounded-full px-2 py-0.5 text-caption', TONE[orderTone(o)])}>
                        {dueText(o.dueAt, now)}
                      </span>
                    </td>
                    <td className="px-4 py-3 tabular-nums">{slotsText(o)}</td>
                    <td className="px-4 py-3 tabular-nums">{o.billRateMax != null ? money(o.billRateMax) : 'None'}</td>
                    <td className="px-4 py-3">
                      {o.jobId ? (
                        <Link className="text-primary underline" href={`/recruiter/jobs/${o.jobId}`}>
                          {jobTitle.get(o.jobId) ?? 'Open job'}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">Not linked</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <CloseOrderButton apiBase={cfg.browser.application} tenantId={cfg.tenantId} id={o.id} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <VmsOrderForm
          apiBase={cfg.browser.application}
          tenantId={cfg.tenantId}
          jobs={jobs.map((j) => ({ id: j.id, title: j.title }))}
        />
      </div>
    </RecruiterShell>
  );
}
