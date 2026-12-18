import Link from 'next/link';
import {
  Button,
  Card,
  cn,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@jobocate/ui';

import { RecruiterShell } from '../../../components/RecruiterShell';
import { deskLoad, deskRows, representativeDesk, type DeskTone } from '../../../lib/desk/desk';

export const dynamic = 'force-dynamic';

/** Representative firm setting until firm settings exist. */
const FIRM_TIME_ZONE = 'America/Toronto';

const TONE_TEXT: Record<DeskTone, string> = {
  danger: 'text-danger',
  warning: 'text-warning',
  ok: 'text-muted-foreground',
};
const TONE_WORD: Record<DeskTone, string> = { danger: 'Urgent', warning: 'Soon', ok: 'OK' };

export default async function DeskPage() {
  // Orders are samples until job orders record which recruiter works them (IATS-259).
  const now = new Date();
  const rows = deskRows(representativeDesk(now), now, FIRM_TIME_ZONE);
  const load = deskLoad(rows);

  return (
    <RecruiterShell
      title="My desk"
      subtitle="Every open order you work, with the one thing that moves it next."
    >
      <div className="flex flex-col gap-5">
        <p role="note" className="rounded-lg bg-info-soft px-4 py-3 text-sm text-info">
          Representative desk. Orders are samples until each order records the recruiter working it.
        </p>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            ['Open orders', String(load.open)],
            ['Need an action', String(load.needAction)],
            ['Waiting on clients', String(load.awaitingClient)],
            ['Oldest open', load.oldestDays === null ? '–' : `${load.oldestDays} days`],
          ].map(([label, value]) => (
            <Card key={label} className="p-4">
              <p className="text-caption text-muted-foreground">{label}</p>
              <p className="mt-1 font-display text-[28px] leading-9 tabular-nums">{value}</p>
            </Card>
          ))}
        </div>

        <Card asChild>
          <section aria-label="Your open orders" className="overflow-x-auto">
            <Table className="min-w-[880px]">
              <TableCaption className="sr-only">
                Your open orders, most urgent next action first, then oldest first.
              </TableCaption>
              <TableHeader>
                <TableRow className="text-left text-caption text-muted-foreground">
                  <TableHead scope="col" className="px-4 py-3">
                    Order
                  </TableHead>
                  <TableHead scope="col" className="px-3 py-3">
                    Requested by
                  </TableHead>
                  <TableHead scope="col" className="px-3 py-3 text-right">
                    Open for
                  </TableHead>
                  <TableHead scope="col" className="px-3 py-3 text-right">
                    Submitted
                  </TableHead>
                  <TableHead scope="col" className="px-4 py-3">
                    Next action
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(({ order: o, ageDays, action }) => (
                  <TableRow key={o.id}>
                    <th scope="row" className="px-4 py-3 text-left font-normal">
                      <span className="font-medium">{o.title}</span>
                      <Link
                        href={`/recruiter/clients/${o.clientId}`}
                        prefetch={false}
                        className="block text-caption text-muted-foreground underline-offset-4 hover:underline"
                      >
                        {o.client}
                      </Link>
                    </th>
                    <TableCell className="px-3 py-3">
                      {o.picName ?? (
                        <span className="font-semibold text-warning">Not recorded</span>
                      )}
                    </TableCell>
                    <TableCell className="px-3 py-3 text-right tabular-nums">
                      {ageDays === 0 ? 'today' : `${ageDays} ${ageDays === 1 ? 'day' : 'days'}`}
                    </TableCell>
                    <TableCell className="px-3 py-3 text-right tabular-nums">
                      {o.submitted}
                      {o.awaitingClient ? (
                        <span className="block text-caption text-muted-foreground">
                          {o.awaitingClient} waiting
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-3">
                        {action.tone === 'ok' ? (
                          <span className="text-sm text-muted-foreground">{action.label}</span>
                        ) : (
                          <Button
                            asChild
                            size="sm"
                            variant={action.tone === 'danger' ? 'default' : 'outline'}
                          >
                            <Link href={action.href} prefetch={false}>
                              {action.label}
                            </Link>
                          </Button>
                        )}
                      </div>
                      <span className="mt-1 block text-caption text-muted-foreground">
                        <span className={cn('mr-1 font-semibold', TONE_TEXT[action.tone])}>
                          {TONE_WORD[action.tone]}
                        </span>
                        {action.why}
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </section>
        </Card>
      </div>
    </RecruiterShell>
  );
}
