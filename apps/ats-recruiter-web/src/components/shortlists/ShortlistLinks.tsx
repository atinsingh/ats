'use client';

import { useState } from 'react';
import { Button } from '@jobocate/ui';
import { linkState, shortlistUrl, type LinkSummary, type ShortlistGroup } from '../../lib/shortlists/shortlists';

const TONE = {
  warning: 'bg-warning-soft text-warning',
  muted: 'bg-muted text-muted-foreground',
  ok: 'bg-success-soft text-success',
} as const;

const control =
  'h-control w-full rounded-lg bg-card px-3 text-sm shadow-card outline-none focus-visible:ring-2 focus-visible:ring-ring';

/**
 * IATS-239: share the people with a client as one private link; the client answers Interview or
 * Pass and it lands on each submittal. Links where the client has gone quiet are called out.
 */
export function ShortlistLinks({
  baseUrl,
  portalUrl,
  groups,
  links,
}: {
  baseUrl: string;
  portalUrl: string | null;
  groups: ShortlistGroup[];
  links: LinkSummary[];
}) {
  const [contact, setContact] = useState<Record<string, string>>({});
  const [made, setMade] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  async function create(g: ShortlistGroup) {
    setProblem('');
    const name = (contact[g.key] ?? '').trim();
    if (!name) {
      setProblem(`Give the name of the person at ${g.clientName} who will review.`);
      return;
    }
    setBusy(g.key);
    try {
      const res = await fetch(`${baseUrl}/api/v1/submittals/shortlists`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jobId: g.jobId,
          clientId: g.clientId,
          contactName: name,
          items: g.people.map((p) => ({ submittalId: p.submittalId, displayName: p.name })),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { token?: string; error?: { message?: string } };
      if (!res.ok || !body.token) setProblem(body.error?.message ?? 'The link could not be made. Try again.');
      else setMade((m) => ({ ...m, [g.key]: portalUrl ? shortlistUrl(portalUrl, body.token!) : body.token! }));
    } catch {
      setProblem('The link could not be made. Try again.');
    } finally {
      setBusy(null);
    }
  }

  if (groups.length === 0 && links.length === 0) return null;
  return (
    <section className="mt-8 flex flex-col gap-4" aria-labelledby="shortlists">
      <div>
        <h2 id="shortlists" className="font-display text-[22px] leading-7">Client shortlists</h2>
        <p className="text-sm text-muted-foreground">
          Send a client one private link to everyone you put forward for an order. They answer Interview or Pass,
          and it lands here. Links last 14 days.
        </p>
        {!portalUrl ? (
          <p className="mt-1 text-sm text-warning">The job portal address is not set, so you will get the code rather than a full link.</p>
        ) : null}
      </div>
      {problem ? <p role="alert" className="text-sm text-danger">{problem}</p> : null}
      {links.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {links.map((l) => {
            const s = linkState(l);
            const group = groups.find((g) => g.jobId === l.jobId && g.clientId === l.clientId);
            return (
              <li key={l.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-card p-3 text-sm shadow-card">
                <span className="font-semibold">{group ? `${group.jobTitle} · ${group.clientName}` : 'Shortlist'}</span>
                <span className="text-muted-foreground">to {l.contactName}, {l.people} {l.people === 1 ? 'person' : 'people'}</span>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${TONE[s.tone]}`}>{s.text}</span>
              </li>
            );
          })}
        </ul>
      ) : null}
      <ul className="flex flex-col gap-3">
        {groups.map((g) => (
          <li key={g.key} className="flex flex-col gap-3 rounded-xl bg-card p-4 shadow-card">
            <p className="font-semibold">
              {g.jobTitle} · {g.clientName}
              <span className="ml-2 font-normal text-muted-foreground">{g.people.map((p) => p.name).join(', ')}</span>
            </p>
            {made[g.key] ? (
              <p className="break-all rounded-lg bg-muted p-3 text-sm">
                Send this to {contact[g.key]}: <span className="font-mono">{made[g.key]}</span>
              </p>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <label className="sr-only" htmlFor={`contact-${g.key}`}>Client contact name</label>
                <input
                  id={`contact-${g.key}`}
                  className={`${control} max-w-xs`}
                  placeholder="Client contact's name"
                  value={contact[g.key] ?? ''}
                  onChange={(e) => setContact((c) => ({ ...c, [g.key]: e.target.value }))}
                />
                <Button variant="secondary" onClick={() => create(g)} disabled={busy !== null}>
                  {busy === g.key ? 'Making link…' : 'Make shortlist link'}
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
