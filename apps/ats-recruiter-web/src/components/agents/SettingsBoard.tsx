'use client';

import { useState, type ReactNode } from 'react';
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Card,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Checkbox,
  cn,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@jobocate/ui';

import {
  CAPABILITY_LABEL,
  capOptions,
  capabilityState,
  disconnected,
  formatSync,
  outOfOfficeError,
  sortConnections,
  type Capability,
  type Connection,
  type ConnectionStatus,
  type FirmPolicy,
} from '../../lib/agents/agents';

const STATUS: Record<ConnectionStatus, { label: string; tone: string }> = {
  disconnected: { label: 'Disconnected', tone: 'bg-danger-soft text-danger' },
  'tasks-only': { label: 'Tasks only', tone: 'bg-info-soft text-info' },
  connected: { label: 'Connected', tone: 'bg-success-soft text-success' },
};

/** The permissions shown on this page, in this order. */
const PERMISSIONS: { cap: Capability; hint: string }[] = [
  { cap: 'interview-reminders', hint: 'Only to candidates who already confirmed the time.' },
  {
    cap: 'timesheet-reminders',
    hint: 'Timesheets live in your back office; Insyght only reminds.',
  },
  { cap: 'shortlist', hint: 'Matches still need you before anyone is contacted.' },
  { cap: 'first-outreach', hint: '' },
  { cap: 'decline-applicants', hint: '' },
  { cap: 'advance-candidates', hint: '' },
];

/**
 * A broken connection, with what it holds, what happened and how to fix it (outside review,
 * packet 3: "Reconnect, view held items and history in context"). Reconnecting needs the live
 * connector, so the button explains the steps and says plainly when it cannot run.
 */
function ConnectionIncident({
  c,
  at,
  timeZone,
  representative,
}: {
  c: Connection;
  at: Date;
  timeZone: string;
  representative: boolean;
}) {
  return (
    <Alert id={`conn-${c.id}`} variant="destructive" className="scroll-mt-4">
      <AlertTitle>
        {c.name} disconnected · {formatSync(c.since, at, timeZone)}
      </AlertTitle>
      <AlertDescription className="flex flex-col gap-3">
        {c.held ? <p>{c.held}</p> : null}
        <div className="grid gap-3 text-foreground md:grid-cols-2">
          {c.heldItems?.length ? (
            <section aria-label={`Held by ${c.name}`} className="rounded-md bg-card p-3">
              <h3 className="text-caption font-semibold text-muted-foreground">
                Waiting to send ({c.heldItems.length})
              </h3>
              <ul className="mt-1 flex flex-col gap-1 text-sm">
                {c.heldItems.map((h) => (
                  <li key={h.label}>
                    {h.label}
                    <span className="text-muted-foreground"> · {h.detail}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {c.history?.length ? (
            <section aria-label={`${c.name} history`} className="rounded-md bg-card p-3">
              <h3 className="text-caption font-semibold text-muted-foreground">What happened</h3>
              <ol className="mt-1 flex flex-col gap-1 text-sm">
                {c.history.map((h) => (
                  <li key={h.at}>
                    <span className="text-muted-foreground">
                      {formatSync(h.at, at, timeZone)} ·{' '}
                    </span>
                    {h.text}
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Dialog>
            <DialogTrigger asChild>
              <Button className="min-h-target">Reconnect {c.name}</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Reconnect {c.name}</DialogTitle>
                <DialogDescription>
                  {c.reconnectBy ? `${c.reconnectBy} can do this. ` : ''}
                  Held items go out once, oldest first, and each one shows in the activity log.
                </DialogDescription>
              </DialogHeader>
              <ol className="list-decimal pl-5 text-sm">
                <li>Sign in to {c.name} with the supplier account.</li>
                <li>Insyght checks the link with a test sync and shows what it found.</li>
                <li>You confirm, then the held items are sent. Nothing is sent twice.</li>
              </ol>
              <p role="note" className="rounded-md bg-info-soft px-3 py-2 text-sm text-info">
                {representative
                  ? `Sample: the ${c.name} connector is not live in this test firm, so it cannot be reconnected from here. Nothing was changed.`
                  : `The ${c.name} connector is not available yet. Ask your firm admin to reconnect it in ${c.name}.`}
              </p>
              <DialogFooter>
                <DialogClose asChild>
                  <Button variant="outline">Close</Button>
                </DialogClose>
                <Button disabled>Start sign-in</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          <Button asChild variant="outline" className="min-h-target">
            <a href="/recruiter/activity">Activity log</a>
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  );
}

/** Radix Select items cannot hold '', so clearing the cover has its own value. */
const NO_COVER = 'none';

function Panel({
  id,
  title,
  hint,
  children,
}: {
  id: string;
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <Card asChild>
      <section aria-labelledby={id} className="flex min-w-0 flex-col gap-4 p-5 sm:p-6">
        <div>
          <h2 id={id} className="font-display text-[22px] leading-7">
            {title}
          </h2>
          {hint ? <p className="text-caption text-muted-foreground">{hint}</p> : null}
        </div>
        {children}
      </section>
    </Card>
  );
}

export function SettingsBoard({
  connections,
  policy,
  enabled: initialEnabled,
  mailboxes,
  colleagues,
  firmSendingMax,
  marginFloor,
  now,
  today,
  timeZone,
  representative,
}: {
  connections: Connection[];
  policy: FirmPolicy;
  enabled: Capability[];
  mailboxes: { id: string; label: string }[];
  colleagues: { id: string; label: string }[];
  firmSendingMax: number;
  /** Firm margin floor, 0 to 1. */
  marginFloor: number;
  /** ISO time the page was rendered, so server and client agree. */
  now: string;
  /** YYYY-MM-DD in the firm's time zone. */
  today: string;
  timeZone: string;
  representative: boolean;
}) {
  const rows = sortConnections(connections);
  const down = disconnected(connections);
  const caps = capOptions(firmSendingMax);
  const [enabled, setEnabled] = useState(initialEnabled);
  const [mailbox, setMailbox] = useState(mailboxes[0]?.id ?? '');
  const [cap, setCap] = useState(String(caps.includes(60) ? 60 : (caps[0] ?? '')));
  const [ooo, setOoo] = useState({ from: '', until: '', coverId: '' });
  const [status, setStatus] = useState('');
  const oooError = outOfOfficeError(ooo, today);
  const at = new Date(now);

  const save = () => {
    if (oooError) {
      setStatus(`Not saved. ${oooError}`);
      return;
    }
    setStatus('Saved for this visit. Settings are not stored until firm settings are connected.');
  };

  return (
    <div className="flex flex-col gap-5">
      {representative ? (
        <p role="note" className="rounded-lg bg-info-soft px-4 py-3 text-sm text-info">
          Representative data. Connections and firm settings are not connected yet, so these are
          samples and changes here are not stored.
        </p>
      ) : null}

      {down.map((c) => (
        <ConnectionIncident
          key={c.id}
          c={c}
          at={at}
          timeZone={timeZone}
          representative={representative}
        />
      ))}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          <Panel id="connections-title" title="Connections">
            <ul className="divide-y divide-border">
              {rows.map((c) => (
                <li
                  key={c.id}
                  className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto_10rem] sm:items-center"
                >
                  <div className="min-w-0">
                    <p className="font-medium">{c.name}</p>
                    <p className="text-caption text-muted-foreground">{c.use}</p>
                  </div>
                  <span
                    className={cn(
                      'w-fit rounded-sm px-2 py-0.5 text-caption font-semibold',
                      STATUS[c.status].tone,
                    )}
                  >
                    {STATUS[c.status].label}
                  </span>
                  <span className="text-caption text-muted-foreground sm:text-right">
                    {c.status === 'disconnected' ? 'Since ' : 'Synced '}
                    {formatSync(c.since, at, timeZone)}
                  </span>
                </li>
              ))}
            </ul>
          </Panel>

          <Panel
            id="permissions-title"
            title="What agents may do without asking"
            hint="Your firm sets the limits and you choose inside them. Anything done without asking still shows in the activity log."
          >
            <div className="flex flex-col gap-3">
              {PERMISSIONS.map(({ cap: c, hint }) => {
                const state = capabilityState(c, policy);
                const open = state.kind === 'open';
                const id = `perm-${c}`;
                return (
                  <label
                    key={c}
                    htmlFor={id}
                    className={cn(
                      'flex items-start gap-3 text-sm',
                      !open && 'text-muted-foreground',
                    )}
                  >
                    <Checkbox
                      id={id}
                      className="mt-0.5"
                      checked={open && enabled.includes(c)}
                      disabled={!open}
                      aria-describedby={`${id}-hint`}
                      onCheckedChange={(checked) =>
                        setEnabled((prev) =>
                          checked === true
                            ? [...new Set([...prev, c])]
                            : prev.filter((x) => x !== c),
                        )
                      }
                    />
                    <span>
                      {CAPABILITY_LABEL[c]}
                      <span id={`${id}-hint`} className="block text-caption text-muted-foreground">
                        {open ? hint : state.reason}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </Panel>
        </div>

        <div className="flex min-w-0 flex-col gap-5">
          <Panel id="sending-title" title="Sending">
            <div className="flex flex-col gap-1 text-sm">
              <Label htmlFor="settingsboard-send-messages-fr" className="font-semibold">
                Send messages from
              </Label>
              <Select value={mailbox} onValueChange={(v) => setMailbox(v)}>
                <SelectTrigger id="settingsboard-send-messages-fr">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {mailboxes.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span className="text-caption text-muted-foreground">
                Candidates reply to this address.
              </span>
            </div>
            <div className="flex flex-col gap-1 text-sm">
              <Label htmlFor="settingsboard-daily-sending-ca" className="font-semibold">
                Daily sending cap
              </Label>
              <Select value={cap} onValueChange={(v) => setCap(v)}>
                <SelectTrigger id="settingsboard-daily-sending-ca">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {caps.map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {n} a day
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span className="text-caption text-muted-foreground">
                Your firm allows up to {firmSendingMax}. Keeps your mailbox in good standing.
              </span>
            </div>
            <div className="flex flex-col gap-1 text-sm">
              <span className="font-semibold">Margin floor</span>
              <p className="tabular-nums">{Math.round(marginFloor * 100)}%</p>
              <span className="text-caption text-muted-foreground">
                Set by your manager. Jobs under it are blocked until you override with a reason.
              </span>
            </div>
          </Panel>

          <Panel
            id="ooo-title"
            title="Out of office"
            hint="Agents hold new outreach and tell clients who covers your desk."
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-semibold">First day away</span>
                <Input
                  type="date"
                  min={today}
                  value={ooo.from}
                  onChange={(e) => setOoo((o) => ({ ...o, from: e.target.value }))}
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-semibold">Last day away</span>
                <Input
                  type="date"
                  min={ooo.from || today}
                  value={ooo.until}
                  onChange={(e) => setOoo((o) => ({ ...o, until: e.target.value }))}
                />
              </label>
            </div>
            <div className="flex flex-col gap-1 text-sm">
              <Label htmlFor="settingsboard-covering-recruit" className="font-semibold">
                Covering recruiter
              </Label>
              <Select
                value={ooo.coverId}
                onValueChange={(v) => setOoo((o) => ({ ...o, coverId: v === NO_COVER ? '' : v }))}
              >
                <SelectTrigger id="settingsboard-covering-recruit">
                  <SelectValue placeholder="Choose a colleague" />
                </SelectTrigger>
                <SelectContent>
                  {ooo.coverId ? <SelectItem value={NO_COVER}>No one</SelectItem> : null}
                  {colleagues.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {oooError && (ooo.from || ooo.until) ? (
              <p className="text-caption text-danger">{oooError}</p>
            ) : null}
          </Panel>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              variant="ghost"
              className="min-h-target"
              onClick={() => {
                setEnabled(initialEnabled);
                setMailbox(mailboxes[0]?.id ?? '');
                setCap(String(caps.includes(60) ? 60 : (caps[0] ?? '')));
                setOoo({ from: '', until: '', coverId: '' });
                setStatus('Changes discarded.');
              }}
            >
              Discard changes
            </Button>
            <Button size="lg" className="min-h-target" onClick={save}>
              Save settings
            </Button>
          </div>
          <p role="status" className="min-h-5 text-right text-caption text-muted-foreground">
            {status}
          </p>
        </div>
      </div>
    </div>
  );
}
