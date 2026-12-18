'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  Alert,
  Button,
  Card,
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
  ERASE_WORD,
  HOLD_MONTHS,
  MAX_MONTHS,
  MIN_MONTHS,
  PURGE_WORD,
  actionsFor,
  confirmed,
  dateText,
  dueText,
  holdUntil,
  kindText,
  parseMonths,
  privacyFailureMessage,
  type DueCandidate,
  type PrivacyRequest,
  type PurgeResult,
  type RetentionRule,
  type Tone,
} from '../../lib/privacy/privacy';

const TONE: Record<Tone, string> = {
  danger: 'bg-danger-soft text-danger',
  warning: 'bg-warning-soft text-warning',
  muted: 'bg-muted text-muted-foreground',
  ok: 'bg-success-soft text-success',
};

type Props = {
  baseUrl: string;
  tenantId: string;
  userId: string;
  initialRequests: PrivacyRequest[];
  initialRule: RetentionRule | null;
  initialDue: DueCandidate[];
  prefill: { id: string; name: string } | null;
  /**
   * Firm admins export, erase and decline (IATS-246). Others log and track requests, so the
   * buttons they cannot use are not shown.
   */
  canDecide?: boolean;
};

/**
 * Access and deletion requests, plus the firm's retention rule. Every step here is taken by a
 * person; erasing and purging need a typed confirmation because they cannot be undone.
 */
export function PrivacyDesk({
  baseUrl,
  tenantId,
  userId,
  initialRequests,
  initialRule,
  initialDue,
  prefill,
  canDecide = true,
}: Props) {
  const base = baseUrl.replace(/\/$/, '');
  const headers = { 'X-Jobocate-Tenant-Id': tenantId, 'X-Jobocate-User-Id': userId };
  const [requests, setRequests] = useState(initialRequests);
  const [showAll, setShowAll] = useState(false);
  const [rule, setRule] = useState(initialRule);
  const [months, setMonths] = useState(initialRule ? String(initialRule.retentionMonths) : '');
  const [due, setDue] = useState(initialDue);
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const [purgeWord, setPurgeWord] = useState('');

  async function call(
    key: string,
    path: string,
    init: RequestInit,
    admin = false,
  ): Promise<Response | null> {
    const refresh = key === 'list' || key === 'due';
    setBusy(key);
    if (!refresh) {
      // A refresh after an action keeps that action's message on screen.
      setProblem('');
      setNotice('');
    }
    try {
      const res = await fetch(`${base}${path}`, {
        ...init,
        headers: { ...headers, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
      });
      if (!res.ok) {
        setProblem(privacyFailureMessage(res.status, admin));
        return null;
      }
      return res;
    } catch {
      setProblem(privacyFailureMessage(0));
      return null;
    } finally {
      setBusy('');
    }
  }

  async function reload(all = showAll) {
    const res = await call('list', `/api/v1/privacy/requests${all ? '' : '?status=OPEN'}`, {
      method: 'GET',
    });
    if (res) setRequests((await res.json()) as PrivacyRequest[]);
  }

  async function reloadDue() {
    const res = await call('due', '/api/v1/privacy/retention/due?limit=100', { method: 'GET' });
    if (res) setDue((await res.json()) as DueCandidate[]);
  }

  async function exportData(r: PrivacyRequest) {
    const res = await call(
      r.id,
      `/api/v1/privacy/requests/${r.id}/export`,
      { method: 'GET' },
      true,
    );
    if (!res) return;
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = `access-request-${r.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setNotice(
      `Downloaded ${r.candidateName ?? 'the person'}'s data. Send it to them through a secure channel.`,
    );
    await reload();
  }

  async function erase(r: PrivacyRequest) {
    const res = await call(
      r.id,
      `/api/v1/privacy/requests/${r.id}/erase`,
      { method: 'POST' },
      true,
    );
    if (!res) return;
    setNotice(`${r.candidateName ?? 'The person'} has been erased from your database.`);
    await reload();
  }

  async function decline(r: PrivacyRequest, reason: string) {
    const res = await call(
      r.id,
      `/api/v1/privacy/requests/${r.id}/decline`,
      { method: 'POST', body: JSON.stringify({ reason }) },
      true,
    );
    if (!res) return;
    setNotice('The request is declined and your reason is recorded.');
    await reload();
  }

  async function saveRule() {
    const m = parseMonths(months);
    if (m == null) {
      setProblem(`Choose a whole number of months from ${MIN_MONTHS} to ${MAX_MONTHS}.`);
      return;
    }
    const res = await call(
      'rule',
      '/api/v1/privacy/retention',
      {
        method: 'PUT',
        body: JSON.stringify({ retentionMonths: m }),
      },
      true,
    );
    if (!res) return;
    setRule((await res.json()) as RetentionRule);
    setNotice(`Retention rule saved: ${m} months.`);
    await reloadDue();
  }

  async function hold(c: DueCandidate) {
    const res = await call(c.candidateProfileId, '/api/v1/privacy/retention/hold', {
      method: 'POST',
      body: JSON.stringify({
        candidateProfileId: c.candidateProfileId,
        until: holdUntil(new Date()),
      }),
    });
    if (!res) return;
    setDue((d) => d.filter((x) => x.candidateProfileId !== c.candidateProfileId));
    setNotice(`${c.fullName ?? 'This person'} is kept for another ${HOLD_MONTHS} months.`);
  }

  async function purge() {
    const res = await call('purge', '/api/v1/privacy/retention/purge', { method: 'POST' }, true);
    if (!res) return;
    const out = (await res.json()) as PurgeResult;
    setPurgeWord('');
    setNotice(
      `Erased ${out.purged} ${out.purged === 1 ? 'person' : 'people'}. ${out.stillDue} still past the rule.`,
    );
    await reloadDue();
  }

  return (
    <div className="flex flex-col gap-6">
      <div aria-live="polite" className="flex flex-col gap-2">
        {problem ? <Alert variant="destructive">{problem}</Alert> : null}
        {notice ? <Alert variant="success">{notice}</Alert> : null}
      </div>

      {prefill ? (
        <NewRequest
          prefill={prefill}
          busy={busy === 'create'}
          onCreate={async (body) => {
            const res = await call('create', '/api/v1/privacy/requests', {
              method: 'POST',
              body: JSON.stringify(body),
            });
            if (!res) return false;
            setNotice(`Request logged for ${prefill.name}. You have 30 days to answer.`);
            await reload();
            return true;
          }}
        />
      ) : null}

      <Card asChild>
        <section className="flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="privacy-requests">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="privacy-requests" className="font-display text-[22px] leading-7">
              {showAll ? 'All requests' : 'Open requests'}
            </h2>
            <Button
              variant="secondary"
              disabled={busy === 'list'}
              onClick={() => {
                const next = !showAll;
                setShowAll(next);
                void reload(next);
              }}
            >
              {showAll ? 'Show open only' : 'Show closed too'}
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            To log a new request, open the person&apos;s profile and choose Privacy request. You
            have 30 days to answer.
          </p>
          {requests.length === 0 ? (
            <p className="text-sm text-muted-foreground">No {showAll ? '' : 'open '}requests.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {requests.map((r) => (
                <RequestRow
                  key={r.id}
                  r={r}
                  busy={busy === r.id}
                  canDecide={canDecide}
                  onExport={() => exportData(r)}
                  onErase={() => erase(r)}
                  onDecline={(reason) => decline(r, reason)}
                />
              ))}
            </ul>
          )}
        </section>
      </Card>

      <Card asChild>
        <section className="flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="privacy-retention">
          <h2 id="privacy-retention" className="font-display text-[22px] leading-7">
            Retention
          </h2>
          <p className="text-sm text-muted-foreground">
            People with no activity for longer than your rule are listed here. Nothing is erased
            until you choose to.
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex w-40 flex-col gap-1 text-sm">
              <span className="font-semibold">Keep for (months)</span>
              <Input
                inputMode="numeric"
                value={months}
                onChange={(e) => setMonths(e.target.value)}
              />
            </label>
            <Button variant="secondary" disabled={busy === 'rule'} onClick={saveRule}>
              Save rule
            </Button>
            {rule?.isDefault ? (
              <span className="text-sm text-muted-foreground">Using the default of 24 months.</span>
            ) : null}
          </div>
          <h3 className="text-base font-semibold">
            {due.length === 0
              ? 'Nobody is past your rule'
              : `Past your rule (${due.length >= 100 ? 'first 100' : due.length})`}
          </h3>
          {due.length > 0 ? (
            <ul className="flex flex-col divide-y divide-border">
              {due.map((c) => (
                <li
                  key={c.candidateProfileId}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"
                >
                  <Link
                    href={`/recruiter/candidates/${c.candidateProfileId}`}
                    className="min-w-0 flex-1 truncate text-sm font-semibold hover:underline"
                  >
                    {c.fullName || 'Unnamed person'}
                  </Link>
                  <span className="text-sm text-muted-foreground">
                    Last active {dateText(c.lastActivityAt)}
                  </span>
                  <Button
                    variant="secondary"
                    disabled={busy === c.candidateProfileId}
                    onClick={() => hold(c)}
                  >
                    Keep {HOLD_MONTHS} more months
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
          {due.length > 0 ? (
            <div className="flex flex-col gap-2 rounded-lg bg-muted p-4">
              <p className="text-sm">
                Erasing removes these people, their resumes and their contact details for good. It
                runs 200 at a time. Type {PURGE_WORD} to confirm.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <Input
                  aria-label={`Type ${PURGE_WORD} to confirm`}
                  className="max-w-[10rem]"
                  value={purgeWord}
                  onChange={(e) => setPurgeWord(e.target.value)}
                />
                <Button
                  variant="destructive"
                  disabled={!confirmed(purgeWord, PURGE_WORD) || busy === 'purge'}
                  onClick={purge}
                >
                  Erase people past the rule
                </Button>
              </div>
            </div>
          ) : null}
        </section>
      </Card>
    </div>
  );
}

function RequestRow({
  r,
  busy,
  canDecide,
  onExport,
  onErase,
  onDecline,
}: {
  r: PrivacyRequest;
  busy: boolean;
  canDecide: boolean;
  onExport: () => void;
  onErase: () => void;
  onDecline: (reason: string) => void;
}) {
  const [mode, setMode] = useState<'' | 'erase' | 'decline'>('');
  const [typed, setTyped] = useState('');
  const status = dueText(r, new Date());
  const actions = actionsFor(r);
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Link
          href={`/recruiter/candidates/${r.candidateProfileId}`}
          className="min-w-0 flex-1 truncate font-semibold hover:underline"
        >
          {r.candidateName || 'Erased person'}
        </Link>
        <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium">
          {kindText(r.kind)}
        </span>
        <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${TONE[status.tone]}`}>
          {status.text}
        </span>
      </div>
      <p className="text-sm text-muted-foreground">
        Received {dateText(r.receivedAt)}
        {r.requesterContact ? (
          <>
            {' '}
            · <span className="break-all">{r.requesterContact}</span>
          </>
        ) : null}
      </p>
      {r.note ? <p className="break-words text-sm">{r.note}</p> : null}
      {!canDecide && actions.length > 0 ? (
        <p className="text-sm text-muted-foreground">A firm administrator answers this request.</p>
      ) : null}
      {canDecide && actions.length > 0 && mode === '' ? (
        <div className="flex flex-wrap gap-2">
          {actions.includes('export') ? (
            <Button disabled={busy} onClick={onExport}>
              Download their data
            </Button>
          ) : null}
          {actions.includes('erase') ? (
            <Button variant="destructive" disabled={busy} onClick={() => setMode('erase')}>
              Erase this person…
            </Button>
          ) : null}
          <Button variant="secondary" disabled={busy} onClick={() => setMode('decline')}>
            Decline…
          </Button>
        </div>
      ) : null}
      {mode === 'erase' ? (
        <div className="flex flex-col gap-2 rounded-lg bg-danger-soft p-3">
          <p className="text-sm text-danger">
            This removes the person, their resumes and contact details for good. Type {ERASE_WORD}{' '}
            to confirm.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label={`Type ${ERASE_WORD} to confirm`}
              className="max-w-[10rem]"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
            <Button
              variant="destructive"
              disabled={!confirmed(typed, ERASE_WORD) || busy}
              onClick={onErase}
            >
              Erase
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setMode('');
                setTyped('');
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
      {mode === 'decline' ? (
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-semibold">Why are you declining? The person may ask.</span>
            <Textarea
              className="min-h-20 w-full"
              maxLength={1000}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button disabled={typed.trim() === '' || busy} onClick={() => onDecline(typed.trim())}>
              Decline request
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setMode('');
                setTyped('');
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

function NewRequest({
  prefill,
  busy,
  onCreate,
}: {
  prefill: { id: string; name: string };
  busy: boolean;
  onCreate: (body: object) => Promise<boolean>;
}) {
  const [kind, setKind] = useState<'ACCESS' | 'DELETION'>('ACCESS');
  const [contact, setContact] = useState('');
  const [note, setNote] = useState('');
  const [done, setDone] = useState(false);
  if (done) return null;
  return (
    <Card asChild>
      <section className="flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="privacy-new">
        <h2 id="privacy-new" className="font-display text-[22px] leading-7">
          Log a request for {prefill.name}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1 text-sm">
            <Label htmlFor="privacydesk-they-asked-to" className="font-semibold">
              They asked to
            </Label>
            <Select value={kind} onValueChange={(v) => setKind(v as 'ACCESS' | 'DELETION')}>
              <SelectTrigger id="privacydesk-they-asked-to">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ACCESS">See the data we hold on them</SelectItem>
                <SelectItem value="DELETION">Delete their data</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-semibold">How they asked (optional)</span>
            <Input
              maxLength={320}
              placeholder="Email or phone they used"
              value={contact}
              onChange={(e) => setContact(e.target.value)}
            />
          </label>
        </div>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-semibold">Note (optional)</span>
          <Textarea
            className="min-h-20 w-full"
            maxLength={1000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        <div>
          <Button
            disabled={busy}
            onClick={async () => {
              const ok = await onCreate({
                candidateProfileId: prefill.id,
                kind,
                requesterContact: contact.trim() || null,
                note: note.trim() || null,
              });
              if (ok) setDone(true);
            }}
          >
            Log request
          </Button>
        </div>
      </section>
    </Card>
  );
}
