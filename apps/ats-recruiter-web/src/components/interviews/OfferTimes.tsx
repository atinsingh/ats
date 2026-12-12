'use client';

import { useState } from 'react';
import {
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
} from '@jobocate/ui';
import type { InterviewBookingLink, InterviewKit, InterviewType } from '@jobocate/api-sdk';
import { zonedToIso } from '../../lib/interviews/interviews';
import {
  MAX_SLOTS,
  TYPE_TEXT,
  bookingUrl,
  slotInstants,
  slotsProblem,
} from '../../lib/interviews/platform';
import { Messages, useInterviewApi } from './useInterviewApi';

type Props = {
  baseUrl: string;
  tenantId: string;
  userId: string;
  applicationId: string;
  candidateName: string;
  kits: InterviewKit[];
  colleagues: { id: string; name: string }[];
  initialLinks: InterviewBookingLink[];
  portalUrl: string | null;
  timeZone: string;
};

const TYPES = Object.keys(TYPE_TEXT) as InterviewType[];
/** Radix Select items cannot use '' as a value, so "no kit" has its own. */
const NO_KIT = 'none';
const STATUS_TEXT: Record<InterviewBookingLink['status'], string> = {
  OPEN: 'Waiting for the candidate',
  BOOKED: 'Booked',
  DECLINED: 'Candidate asked for other times',
  WITHDRAWN: 'Withdrawn',
};

/**
 * Offers a candidate a few interview times on a private link (IATS-244). The candidate picks one
 * on the job portal; the interview is then scheduled with the chosen round and panel.
 */
export function OfferTimes(props: Props) {
  const {
    baseUrl,
    tenantId,
    userId,
    applicationId,
    candidateName,
    kits,
    colleagues,
    portalUrl,
    timeZone,
  } = props;
  const api = useInterviewApi(baseUrl, tenantId, userId);
  const [links, setLinks] = useState(props.initialLinks);
  const [kitId, setKitId] = useState(kits[0]?.id ?? '');
  const kit = kits.find((k) => k.id === kitId) ?? null;
  const [type, setType] = useState<InterviewType>(kit?.interviewType ?? 'VIDEO');
  const [minutes, setMinutes] = useState(kit?.durationMinutes ?? 45);
  const [location, setLocation] = useState('');
  const [panel, setPanel] = useState<string[]>([userId]);
  const [rows, setRows] = useState([{ date: '', time: '' }]);
  const [days, setDays] = useState(14);
  const [made, setMade] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  function chooseKit(id: string) {
    setKitId(id);
    const k = kits.find((x) => x.id === id);
    if (k) {
      setType(k.interviewType);
      setMinutes(k.durationMinutes);
    }
  }

  async function offer(e: React.FormEvent) {
    e.preventDefault();
    const slots = slotInstants(rows, (d, t) => zonedToIso(d, t, timeZone));
    const problem = slotsProblem(slots, new Date());
    if (problem) return api.setProblem(problem);
    if (panel.length > 10) return api.setProblem('A panel has at most 10 people.');
    const r = await api.call<{ link: InterviewBookingLink; token: string }>(
      'offer',
      '/api/v1/interview-bookings',
      {
        method: 'POST',
        body: JSON.stringify({
          applicationId,
          type,
          durationMinutes: minutes,
          kitId: kitId || undefined,
          location: location.trim() || undefined,
          panelUserIds: panel,
          slots,
          expiresInDays: days,
        }),
      },
    );
    if (!r) return;
    setLinks((l) => [r.link, ...l]);
    setMade(bookingUrl(portalUrl ?? '', r.token));
    setCopied(false);
    setRows([{ date: '', time: '' }]);
  }

  async function withdraw(id: string) {
    const l = await api.call<InterviewBookingLink>(
      'withdraw',
      `/api/v1/interview-bookings/${id}/withdraw`,
      {
        method: 'POST',
      },
    );
    if (l) {
      setLinks((all) => all.map((x) => (x.id === l.id ? l : x)));
      api.setNotice('Link withdrawn. The candidate can no longer book from it.');
    }
  }

  const when = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex flex-col gap-6">
        <Messages problem={api.problem} notice={api.notice} />
        {made ? (
          <Card asChild>
            <section className="flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="link-title">
              <h2 id="link-title" className="font-display text-lg">
                Send this link to {candidateName}
              </h2>
              <p className="text-sm text-muted-foreground">
                It is shown once. Anyone with it can book, so send it only to the candidate.
                {!portalUrl ? ' Set NEXT_PUBLIC_JOB_PORTAL_URL to show the full address.' : ''}
              </p>
              <code className="break-all rounded-lg bg-muted p-3 text-caption">{made}</code>
              <div>
                <Button
                  variant="secondary"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(made);
                      setCopied(true);
                    } catch {
                      setCopied(false);
                    }
                  }}
                >
                  {copied ? 'Copied' : 'Copy link'}
                </Button>
              </div>
            </section>
          </Card>
        ) : null}

        <Card asChild>
          <form
            className="flex flex-col gap-4 p-5 sm:p-6"
            onSubmit={offer}
            aria-labelledby="offer-title"
          >
            <h2 id="offer-title" className="font-display text-lg">
              Offer times
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1 text-sm">
                <Label htmlFor="offertimes-round">Round</Label>
                <Select
                  value={kitId || NO_KIT}
                  onValueChange={(v) => chooseKit(v === NO_KIT ? '' : v)}
                >
                  <SelectTrigger id="offertimes-round">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_KIT}>No kit</SelectItem>
                    {kits.map((k) => (
                      <SelectItem key={k.id} value={k.id}>
                        {k.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1 text-sm">
                <Label htmlFor="offertimes-type">Type</Label>
                <Select value={type} onValueChange={(v) => setType(v as InterviewType)}>
                  <SelectTrigger id="offertimes-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TYPES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {TYPE_TEXT[t]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <label className="flex flex-col gap-1 text-sm">
                <span>Minutes</span>
                <Input
                  type="number"
                  min={10}
                  max={480}
                  value={minutes}
                  onChange={(e) => setMinutes(Number(e.target.value))}
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span>Link expires after (days)</span>
                <Input
                  type="number"
                  min={1}
                  max={30}
                  value={days}
                  onChange={(e) => setDays(Number(e.target.value))}
                />
              </label>
            </div>
            <label className="flex flex-col gap-1 text-sm">
              <span>Where (optional): an address or a meeting link</span>
              <Input
                value={location}
                maxLength={500}
                onChange={(e) => setLocation(e.target.value)}
              />
            </label>

            <fieldset className="flex flex-col gap-2">
              <legend className="text-sm font-medium">Times ({timeZone.replace('_', ' ')})</legend>
              {rows.map((r, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2">
                  <Input
                    aria-label={`Date ${i + 1}`}
                    className="sm:w-44"
                    type="date"
                    value={r.date}
                    onChange={(e) =>
                      setRows((x) =>
                        x.map((y, n) => (n === i ? { ...y, date: e.target.value } : y)),
                      )
                    }
                  />
                  <Input
                    aria-label={`Time ${i + 1}`}
                    className="sm:w-32"
                    type="time"
                    step={900}
                    value={r.time}
                    onChange={(e) =>
                      setRows((x) =>
                        x.map((y, n) => (n === i ? { ...y, time: e.target.value } : y)),
                      )
                    }
                  />
                  {rows.length > 1 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setRows((x) => x.filter((_, n) => n !== i))}
                    >
                      Remove
                    </Button>
                  ) : null}
                </div>
              ))}
              {rows.length < MAX_SLOTS ? (
                <div>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() =>
                      setRows((x) => [...x, { date: x[x.length - 1]?.date ?? '', time: '' }])
                    }
                  >
                    Add a time
                  </Button>
                </div>
              ) : null}
            </fieldset>

            <fieldset className="flex flex-col gap-2">
              <legend className="text-sm font-medium">Panel</legend>
              {colleagues.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Colleague names are not available; you are on the panel.
                </p>
              ) : (
                <ul className="grid gap-2 sm:grid-cols-2">
                  {colleagues.map((c) => (
                    <li key={c.id}>
                      <label className="flex items-center gap-2 text-sm">
                        <Checkbox
                          checked={panel.includes(c.id)}
                          onCheckedChange={(checked) =>
                            setPanel((p) =>
                              checked === true ? [...p, c.id] : p.filter((x) => x !== c.id),
                            )
                          }
                        />
                        {c.id === userId ? `${c.name} (you)` : c.name}
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </fieldset>
            <div>
              <Button type="submit" disabled={api.busy === 'offer'}>
                {api.busy === 'offer' ? 'Creating link…' : 'Create booking link'}
              </Button>
            </div>
          </form>
        </Card>
      </div>

      <Card asChild>
        <section className="flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="links-title">
          <h2 id="links-title" className="font-display text-lg">
            Links sent
          </h2>
          {links.length === 0 ? (
            <p className="text-sm text-muted-foreground">None yet.</p>
          ) : (
            <ul className="flex flex-col gap-4 text-sm">
              {links.map((l) => (
                <li key={l.id} className="flex flex-col gap-1">
                  <span className="font-medium">
                    {kits.find((k) => k.id === l.kitId)?.name ?? TYPE_TEXT[l.type]} ·{' '}
                    {STATUS_TEXT[l.status]}
                  </span>
                  {l.status === 'BOOKED' && l.bookedStart ? (
                    <span className="text-muted-foreground">
                      {when.format(new Date(l.bookedStart))}
                      {l.interviewId ? (
                        <>
                          {' · '}
                          <a
                            className="hover:underline"
                            href={`/recruiter/interviews/${l.interviewId}`}
                          >
                            Open interview
                          </a>
                        </>
                      ) : null}
                    </span>
                  ) : null}
                  {l.status === 'OPEN' ? (
                    <>
                      <span className="text-muted-foreground">
                        {l.openSlots.length} {l.openSlots.length === 1 ? 'time' : 'times'} open,
                        expires {when.format(new Date(l.expiresAt))}
                      </span>
                      <div>
                        <Button
                          variant="ghost"
                          disabled={api.busy === 'withdraw'}
                          onClick={() => withdraw(l.id)}
                        >
                          Withdraw
                        </Button>
                      </div>
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </Card>
    </div>
  );
}
