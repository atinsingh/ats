'use client';

import Link from 'next/link';
import { useId, useState, type ReactNode } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '@jobocate/ui';
import {
  KINDS,
  MAX_NOTE,
  bucketOf,
  canOrder,
  checksFailureMessage,
  dateText,
  dateTimeText,
  kindText,
  noteProblem,
  providerText,
  resultText,
  statusText,
  stepsFor,
  waitText,
  openCheckFor,
  type Bucket,
  type Check,
  type CheckKind,
  type NoticeChannel,
  type Settings,
  type Tone,
} from '../../lib/checks/checks';

const TONE: Record<Tone, string> = {
  danger: 'bg-danger-soft text-danger',
  warning: 'bg-warning-soft text-warning',
  muted: 'bg-muted text-muted-foreground',
  ok: 'bg-success-soft text-success',
  info: 'bg-info-soft text-info',
};
const CHANNELS: { value: NoticeChannel; label: string }[] = [
  { value: 'EMAIL', label: 'Email' },
  { value: 'MAIL', label: 'Mail' },
  { value: 'IN_PERSON', label: 'In person' },
];
const SECTIONS: { bucket: Bucket; title: string; empty: string }[] = [
  { bucket: 'decide', title: 'Needs a person', empty: 'Nothing is waiting on you.' },
  { bucket: 'waiting', title: 'With the partner', empty: 'No checks in progress.' },
  { bucket: 'done', title: 'Done', empty: 'No finished checks yet.' },
];

type Props = {
  baseUrl: string;
  tenantId: string;
  userId: string;
  initialChecks: Check[];
  initialSettings: Settings | null;
  names: Record<string, string>;
  prefill: { applicationId: string; name: string; email: string; identityOnly?: boolean } | null;
};

/**
 * Background checks through the firm's partner. The partner invites the candidate and collects
 * consent; results come back as a level, and every decision after that is a person's.
 */
export function ChecksDesk({
  baseUrl,
  tenantId,
  userId,
  initialChecks,
  initialSettings,
  names,
  prefill,
}: Props) {
  const headers = { 'X-Jobocate-Tenant-Id': tenantId, 'X-Jobocate-User-Id': userId };
  const [checks, setChecks] = useState(initialChecks);
  const [settings, setSettings] = useState(initialSettings);
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');

  async function call<T>(
    key: string,
    path: string,
    init: RequestInit,
    admin = false,
  ): Promise<T | null> {
    setBusy(key);
    setProblem('');
    setNotice('');
    try {
      const res = await fetch(`${baseUrl}${path}`, {
        ...init,
        headers: { ...headers, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
      });
      if (!res.ok) {
        let message: string | null = null;
        try {
          message = ((await res.json()) as { error?: { message?: string } }).error?.message ?? null;
        } catch {
          // no body
        }
        setProblem(checksFailureMessage(res.status, message, admin));
        return null;
      }
      return (await res.json()) as T;
    } catch {
      setProblem(checksFailureMessage(0));
      return null;
    } finally {
      setBusy('');
    }
  }

  function replace(updated: Check) {
    setChecks((list) =>
      list.some((c) => c.id === updated.id)
        ? list.map((c) => (c.id === updated.id ? updated : c))
        : [updated, ...list],
    );
  }

  async function step(c: Check, path: string, body: unknown, done: string): Promise<boolean> {
    const updated = await call<Check>(c.id, `/api/v1/background-checks/${c.id}/${path}`, {
      method: 'POST',
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!updated) return false;
    replace(updated);
    setNotice(done);
    return true;
  }

  const now = new Date();
  const name = (c: Check) => names[c.candidateProfileId] ?? 'Candidate';

  return (
    <div className="flex flex-col gap-6">
      <div aria-live="polite" className="flex flex-col gap-2">
        {problem ? <Alert variant="destructive">{problem}</Alert> : null}
        {notice ? <Alert variant="success">{notice}</Alert> : null}
      </div>

      {prefill && openCheckFor(checks, prefill.applicationId) ? (
        notice ? null : (
          <p className="rounded-lg bg-info-soft px-4 py-3 text-sm text-foreground">
            {prefill.name} already has a check in progress for this offer. Follow it below under With
            the partner or Needs a person.
          </p>
        )
      ) : prefill ? (
        <OrderForm
          prefill={prefill}
          busy={busy === 'order'}
          onOrder={async (kinds, email) => {
            const created = await call<Check>('order', '/api/v1/background-checks', {
              method: 'POST',
              body: JSON.stringify({
                applicationId: prefill.applicationId,
                kinds,
                candidateEmail: email,
                disclosureGiven: true,
              }),
            });
            if (!created) return false;
            replace(created);
            setNotice(
              `Ordered. ${providerText(created.provider)} will email ${prefill.name} to give consent and their details.`,
            );
            return true;
          }}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          To order a check, open a candidate whose application has an offer and choose Background
          check.
        </p>
      )}

      {SECTIONS.map((s) => {
        const rows = checks.filter((c) => bucketOf(c) === s.bucket);
        return (
          <Card asChild key={s.bucket}>
            <section
              className="flex flex-col gap-4 p-5 sm:p-6"
              aria-labelledby={`checks-${s.bucket}`}
            >
              <h2 id={`checks-${s.bucket}`} className="font-display text-[22px] leading-7">
                {s.title}{' '}
                {rows.length ? (
                  <span className="text-muted-foreground">({rows.length})</span>
                ) : null}
              </h2>
              {rows.length === 0 ? (
                <p className="text-sm text-muted-foreground">{s.empty}</p>
              ) : (
                <ul className="flex flex-col divide-y divide-border">
                  {rows.map((c) => (
                    <CheckRow
                      key={c.id}
                      c={c}
                      name={name(c)}
                      now={now}
                      busy={busy === c.id}
                      onRefresh={async () => {
                        const u = await call<Check>(
                          c.id,
                          `/api/v1/background-checks/${c.id}/refresh`,
                          { method: 'POST' },
                        );
                        if (u) replace(u);
                      }}
                      onCancel={() => step(c, 'cancel', null, 'Cancelled.')}
                      onProceed={() =>
                        step(c, 'proceed', null, `Recorded: you are going ahead with ${name(c)}.`)
                      }
                      onPreNotice={(channel, note) =>
                        step(
                          c,
                          'adverse-action/pre-notice',
                          { channel, assessmentNote: note, reportAndRightsIncluded: true },
                          'Pre-adverse notice recorded. The waiting period has started.',
                        )
                      }
                      onDispute={() =>
                        step(
                          c,
                          'adverse-action/dispute',
                          null,
                          'Dispute recorded. The final notice is on hold.',
                        )
                      }
                      onResolve={() =>
                        step(
                          c,
                          'adverse-action/dispute-resolved',
                          null,
                          'Dispute resolved. A new waiting period has started.',
                        )
                      }
                      onFinal={(channel) =>
                        step(
                          c,
                          'adverse-action/final',
                          { channel },
                          'Final notice recorded. Move the application yourself when you are ready.',
                        )
                      }
                    />
                  ))}
                </ul>
              )}
            </section>
          </Card>
        );
      })}

      <SettingsCard
        settings={settings}
        busy={busy === 'settings'}
        onSave={async (body) => {
          const s = await call<Settings>(
            'settings',
            '/api/v1/background-checks/settings',
            { method: 'PUT', body: JSON.stringify(body) },
            true,
          );
          if (!s) return;
          setSettings(s);
          setNotice('Settings saved.');
        }}
      />
    </div>
  );
}

function Chip({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <Badge className={`font-semibold ${TONE[tone]}`}>{children}</Badge>;
}

function OrderForm({
  prefill,
  busy,
  onOrder,
}: {
  prefill: { applicationId: string; name: string; email: string; identityOnly?: boolean };
  busy: boolean;
  onOrder: (kinds: CheckKind[], email: string) => Promise<boolean>;
}) {
  const [kinds, setKinds] = useState<CheckKind[]>(['IDENTITY']);
  const identityOnly = prefill.identityOnly === true;
  const choices = identityOnly ? KINDS.filter((k) => k.kind === 'IDENTITY') : KINDS;
  const [email, setEmail] = useState(prefill.email);
  const [told, setTold] = useState(false);
  const [done, setDone] = useState(false);
  const problem = canOrder(kinds, email, told);
  if (done) return null;
  return (
    <Card asChild>
      <section className="flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="checks-order">
        <h2 id="checks-order" className="font-display text-[22px] leading-7">
          {identityOnly
            ? `Confirm ${prefill.name}'s identity before the final interview`
            : `Order a check for ${prefill.name}`}
        </h2>
        {identityOnly ? (
          <p className="text-sm text-muted-foreground">
            Only the identity check can run before an offer. Record checks wait until a person makes
            an offer.
          </p>
        ) : null}
        <p className="text-sm text-muted-foreground">
          Order only the checks this job needs. The partner emails the candidate, who gives consent
          and their details on the partner&apos;s own pages. We never see their SIN or date of
          birth.
        </p>
        <fieldset className="grid gap-2 sm:grid-cols-2">
          <legend className="mb-1 text-sm font-semibold">Checks</legend>
          {choices.map((k) => (
            <label key={k.kind} className="flex items-start gap-2 text-sm">
              <Checkbox
                className="mt-0.5"
                checked={kinds.includes(k.kind)}
                onCheckedChange={(checked) =>
                  setKinds((list) =>
                    checked === true ? [...list, k.kind] : list.filter((x) => x !== k.kind),
                  )
                }
              />
              <span>
                <span className="font-semibold">{k.label}</span>
                <span className="block text-muted-foreground">{k.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <label className="flex max-w-md flex-col gap-1 text-sm">
          <span className="font-semibold">Candidate email</span>
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="flex items-start gap-2 text-sm">
          <Checkbox
            className="mt-0.5"
            checked={told}
            onCheckedChange={(checked) => setTold(checked === true)}
          />
          <span>
            {identityOnly
              ? 'I told the candidate, in writing, that our partner will confirm their identity before the final interview.'
              : 'I told the candidate, in writing, that we will run a background check through our partner for this offer.'}
          </span>
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            disabled={busy || problem != null}
            onClick={async () => {
              if (await onOrder(kinds, email.trim())) setDone(true);
            }}
          >
            Order check
          </Button>
          {problem ? <span className="text-sm text-muted-foreground">{problem}</span> : null}
        </div>
      </section>
    </Card>
  );
}

function CheckRow({
  c,
  name,
  now,
  busy,
  onRefresh,
  onCancel,
  onProceed,
  onPreNotice,
  onDispute,
  onResolve,
  onFinal,
}: {
  c: Check;
  name: string;
  now: Date;
  busy: boolean;
  onRefresh: () => void;
  onCancel: () => void;
  onProceed: () => void;
  onPreNotice: (channel: NoticeChannel, note: string) => Promise<boolean>;
  onDispute: () => void;
  onResolve: () => void;
  onFinal: (channel: NoticeChannel) => void;
}) {
  const sentById = useId();
  const [adverseOpen, setAdverseOpen] = useState(false);
  const [channel, setChannel] = useState<NoticeChannel>('EMAIL');
  const [note, setNote] = useState('');
  const [included, setIncluded] = useState(false);
  const status = statusText(c.status);
  const result = resultText(c.result);
  const steps = stepsFor(c);
  const wait = waitText(c.adverse?.waitUntil ?? null, now);
  const stage = c.adverse?.stage ?? null;
  const noteError = noteProblem(note);

  return (
    <li className="flex flex-col gap-3 py-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Link
          href={`/recruiter/candidates/${c.candidateProfileId}?app=${c.applicationId}`}
          className="min-w-0 truncate text-sm font-semibold hover:underline"
        >
          {name}
        </Link>
        <Chip tone={status.tone}>{status.text}</Chip>
        {result ? <Chip tone={result.tone}>{result.text}</Chip> : null}
        {c.adverse?.decision === 'PROCEED' ? <Chip tone="ok">Going ahead</Chip> : null}
        {stage === 'PRE_NOTICE_SENT' ? <Chip tone="warning">Pre-adverse notice sent</Chip> : null}
        {stage === 'DISPUTED' ? <Chip tone="warning">Candidate disputes the report</Chip> : null}
        {stage === 'FINAL_NOTICE_SENT' ? <Chip tone="muted">Final notice sent</Chip> : null}
      </div>
      <p className="text-sm text-muted-foreground">
        {c.kinds.map(kindText).join(', ')} · {providerText(c.provider)} · ordered{' '}
        {dateText(c.orderedAt)}
        {c.failureCode ? ` · ${c.failureCode}` : ''}
      </p>
      {c.status === 'ACTION_REQUIRED' ? (
        <p className="text-sm">
          The partner needs something from you or the candidate. Open the case in the partner&apos;s
          portal.
        </p>
      ) : null}
      {stage === 'PRE_NOTICE_SENT' || stage === 'DISPUTED' ? (
        <p className="text-sm">{wait.text}</p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {c.reportUrl ? (
          <Button asChild variant="outline" size="sm">
            <a href={c.reportUrl} target="_blank" rel="noopener noreferrer">
              Open report at {providerText(c.provider)}
            </a>
          </Button>
        ) : null}
        {steps.includes('refresh') ? (
          <Button variant="secondary" disabled={busy} onClick={onRefresh}>
            Check status now
          </Button>
        ) : null}
        {steps.includes('cancel') ? (
          <Button variant="secondary" disabled={busy} onClick={onCancel}>
            Cancel check
          </Button>
        ) : null}
        {steps.includes('proceed') ? (
          <Button disabled={busy} onClick={onProceed}>
            {stage ? 'Withdraw and go ahead' : 'Go ahead with the offer'}
          </Button>
        ) : null}
        {steps.includes('preNotice') && !adverseOpen ? (
          <Button variant="secondary" disabled={busy} onClick={() => setAdverseOpen(true)}>
            Consider adverse action
          </Button>
        ) : null}
        {steps.includes('dispute') ? (
          <Button variant="secondary" disabled={busy} onClick={onDispute}>
            Candidate disputes
          </Button>
        ) : null}
        {steps.includes('resolve') ? (
          <Button
            variant="secondary"
            disabled={busy || c.status !== 'COMPLETE'}
            onClick={onResolve}
          >
            Dispute resolved
          </Button>
        ) : null}
        {steps.includes('final') ? (
          <>
            <Select value={channel} onValueChange={(v) => setChannel(v as NoticeChannel)}>
              <SelectTrigger
                aria-label="How the final notice was delivered"
                className="w-auto min-w-[9rem]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CHANNELS.map((ch) => (
                  <SelectItem key={ch.value} value={ch.value}>
                    {ch.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="destructive"
              disabled={busy || !wait.over}
              onClick={() => onFinal(channel)}
            >
              Record final notice
            </Button>
          </>
        ) : null}
      </div>

      {adverseOpen && steps.includes('preNotice') ? (
        <div className="flex flex-col gap-3 rounded-lg bg-muted p-4">
          <p className="text-sm">
            Read the full report first. Before deciding, send the candidate a pre-adverse notice
            with a copy of the report and a summary of their rights, then wait so they can respond.
            The result alone never decides.
          </p>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-semibold">Your assessment</span>
            <span className="text-muted-foreground">
              How the record relates to this job, how long ago it was, and any rehabilitation or
              explanation.
            </span>
            <Textarea
              className="min-h-28"
              maxLength={MAX_NOTE}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 text-sm">
              <Label htmlFor={sentById} className="font-semibold">
                Sent by
              </Label>
              <Select value={channel} onValueChange={(v) => setChannel(v as NoticeChannel)}>
                <SelectTrigger id={sentById} className="w-auto min-w-[9rem]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CHANNELS.map((ch) => (
                    <SelectItem key={ch.value} value={ch.value}>
                      {ch.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={included}
                onCheckedChange={(checked) => setIncluded(checked === true)}
              />
              The notice included a copy of the report and a summary of rights
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="destructive"
              disabled={busy || noteError != null || !included}
              onClick={async () => {
                if (await onPreNotice(channel, note.trim())) setAdverseOpen(false);
              }}
            >
              Record pre-adverse notice
            </Button>
            <Button variant="secondary" onClick={() => setAdverseOpen(false)}>
              Not now
            </Button>
            {noteError && note.length > 0 ? (
              <span className="text-sm text-muted-foreground">{noteError}</span>
            ) : null}
          </div>
        </div>
      ) : null}

      {c.adverse?.preNoticeSentAt ? (
        <p className="text-xs text-muted-foreground">
          Pre-adverse notice {dateTimeText(c.adverse.preNoticeSentAt)}
          {c.adverse.disputeOpenedAt ? ` · dispute ${dateTimeText(c.adverse.disputeOpenedAt)}` : ''}
          {c.adverse.finalNoticeSentAt
            ? ` · final notice ${dateTimeText(c.adverse.finalNoticeSentAt)}`
            : ''}
        </p>
      ) : null}
    </li>
  );
}

function SettingsCard({
  settings,
  busy,
  onSave,
}: {
  settings: Settings | null;
  busy: boolean;
  onSave: (body: { adverseWaitBusinessDays: number }) => Promise<void>;
}) {
  const [days, setDays] = useState(String(settings?.adverseWaitBusinessDays ?? 5));
  const n = /^\d{1,2}$/.test(days.trim()) ? Number(days.trim()) : NaN;
  const daysOk = n >= 1 && n <= 30;
  return (
    <Card asChild>
      <section className="flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="checks-settings">
        <h2 id="checks-settings" className="font-display text-[22px] leading-7">
          Settings
        </h2>
        <p className="text-sm text-muted-foreground">
          Partner: {settings ? providerText(settings.provider) : 'unknown'}
          {settings?.providerGroupId ? '' : ' (Insyght has not set up your firm yet)'}. Insyght runs
          the partner account for your firm; contact Insyght support to change it. Only a firm
          administrator can change the waiting period.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex w-48 flex-col gap-1 text-sm">
            <span className="font-semibold">Waiting period (business days)</span>
            <Input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} />
          </label>
          <Button
            variant="secondary"
            disabled={busy || !daysOk}
            onClick={() => onSave({ adverseWaitBusinessDays: n })}
          >
            Save settings
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          The waiting period runs between the pre-adverse notice and the final notice. Five business
          days is the common minimum; set more if your province, state or city asks for it.
        </p>
      </section>
    </Card>
  );
}
