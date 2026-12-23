'use client';

import { useMemo, useState } from 'react';
import { createJobocateClient } from '@jobocate/api-sdk';
import { Button, Textarea } from '@jobocate/ui';
import { mailLink } from '../../lib/mail-link';
import { serviceMessage } from '../../lib/submittals/form';
import { SendLink } from '../SendLink';
import { RewriteNote } from './RewriteNote';
import {
  MAX_SUMMARY,
  contactEmail,
  defaultReplyBy,
  linkState,
  reminderMail,
  replyByInstant,
  replyDay,
  shortlistUrl,
  type LinkSummary,
  type ShortlistGroup,
} from '../../lib/shortlists/shortlists';

const TONE = {
  warning: 'bg-warning-soft text-warning',
  muted: 'bg-muted text-muted-foreground',
  ok: 'bg-success-soft text-success',
} as const;

const control =
  'h-control w-full rounded-lg bg-card px-3 text-sm shadow-card outline-none focus-visible:ring-2 focus-visible:ring-ring';

const spoken = (text: string, said: string) => `${text.trim()}${text.trim() ? '\n' : ''}${said}`;

/**
 * IATS-239: share the people with a client as one private link; the client answers Interview or
 * Pass and it lands on each submittal. Links where the client has gone quiet are called out.
 */
export function ShortlistLinks({
  baseUrl,
  tenantId,
  portalUrl,
  firmName,
  ai,
  groups,
  links: initialLinks,
  today,
}: {
  baseUrl: string;
  tenantId: string;
  portalUrl: string | null;
  /** Shown to the client on the link (IATS-271). From the firm's own settings, or null. */
  firmName: string | null;
  /** A real model is connected. */
  ai: boolean;
  groups: ShortlistGroup[];
  links: LinkSummary[];
  /** ISO time the page was drawn, for the reply-by default. */
  today: string;
}) {
  const api = useMemo(
    () => createJobocateClient({ baseUrl, getTenantId: () => tenantId }),
    [baseUrl, tenantId],
  );
  const [links, setLinks] = useState(initialLinks);
  const firstReply = defaultReplyBy(new Date(today));
  const [replyBy, setReplyBy] = useState<Record<string, string>>({});
  const [contact, setContact] = useState<Record<string, string>>({});
  const nameFor = (g: ShortlistGroup) => contact[g.key] ?? g.contacts?.[0]?.name ?? '';
  const [summary, setSummary] = useState<Record<string, string>>({});
  const [made, setMade] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  async function create(g: ShortlistGroup) {
    setProblem('');
    const name = nameFor(g).trim();
    if (!name) {
      setProblem(`Give the name of the person at ${g.clientName} who will review.`);
      return;
    }
    const due = replyByInstant(replyBy[g.key] ?? firstReply);
    if (!due) {
      setProblem('Choose the date you would like an answer by.');
      return;
    }
    setBusy(g.key);
    try {
      const made = await api.shortlists.create({
        jobId: g.jobId,
        clientId: g.clientId,
        contactName: name,
        replyBy: due,
        ...(firmName ? { firmName } : {}),
        items: g.people.map((p) => ({
          submittalId: p.submittalId,
          displayName: p.name,
          summary: (summary[p.submittalId] ?? p.summary).trim() || undefined,
        })),
      });
      setMade((m) => ({
        ...m,
        [g.key]: portalUrl ? shortlistUrl(portalUrl, made.token) : made.token,
      }));
    } catch (e) {
      setProblem(serviceMessage(e, 'The link could not be made. Try again.'));
    } finally {
      setBusy(null);
    }
  }

  /** Only on the recruiter's click: their mail app opens with the reminder, and the time is kept. */
  async function reminded(l: LinkSummary) {
    try {
      await api.shortlists.reminded(l.id);
      setLinks((all) =>
        all.map((x) => (x.id === l.id ? { ...x, lastRemindedAt: new Date().toISOString() } : x)),
      );
    } catch {
      setProblem(
        'Your email opened, but the reminder could not be noted here. It is still fine to send.',
      );
    }
  }

  const open = links.filter((l) => l.open && l.waiting > 0);
  const done = links.length - open.length;
  if (groups.length === 0 && links.length === 0) return null;
  return (
    <section className="mt-8 flex flex-col gap-4" aria-labelledby="shortlists">
      <div>
        <h2 id="shortlists" className="text-section-title">
          Client shortlists
        </h2>
        <p className="text-sm text-muted-foreground">
          Send a client one private link to everyone you put forward for an order. They answer
          Interview or Pass, or ask a question, and it lands here. Links last 14 days. A client who
          has not answered by the date you set is flagged for a reminder.
        </p>
        {!portalUrl ? (
          <p className="mt-1 text-sm text-warning">
            The job portal address is not set, so you will get the code rather than a full link.
          </p>
        ) : null}
      </div>
      {problem ? (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      ) : null}
      {open.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {open.map((l) => {
            const s = linkState(l);
            const group = groups.find((g) => g.jobId === l.jobId && g.clientId === l.clientId);
            const mail = reminderMail(l, group?.jobTitle ?? 'your order');
            return (
              <li
                key={l.id}
                className="flex flex-wrap items-center gap-3 rounded-xl bg-card p-3 text-sm shadow-card"
              >
                <span className="font-semibold">
                  {group ? `${group.jobTitle} · ${group.clientName}` : 'Shortlist'}
                </span>
                <span className="text-muted-foreground">
                  to {l.contactName}, {l.people} {l.people === 1 ? 'person' : 'people'}
                  {l.nameDisplay === 'INITIALS' ? ', initials only' : ''}
                </span>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${TONE[s.tone]}`}>
                  {s.text}
                </span>
                {l.quiet ? (
                  <Button asChild variant="secondary" size="sm">
                    <a
                      href={mailLink(
                        mail.subject,
                        mail.body,
                        group ? contactEmail(group, l.contactName) : undefined,
                      )}
                      onClick={() => void reminded(l)}
                    >
                      Remind client<span className="sr-only"> {l.contactName}</span>
                    </a>
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {done ? (
        <p className="text-sm text-muted-foreground">
          {done} earlier {done === 1 ? 'link is' : 'links are'} answered or closed.
        </p>
      ) : null}
      <ul className="flex flex-col gap-3">
        {groups.map((g) => (
          <li key={g.key} className="flex flex-col gap-3 rounded-xl bg-card p-4 shadow-card">
            <p className="font-semibold">
              {g.jobTitle} · {g.clientName}
              <span className="ml-2 font-normal text-muted-foreground">
                {g.people.map((p) => p.name).join(', ')}
              </span>
            </p>
            {made[g.key] ? (
              <SendLink
                url={made[g.key]!}
                subject={`${g.jobTitle}: ${g.people.length === 1 ? '1 person' : `${g.people.length} people`} for you to review`}
                to={contactEmail(g, nameFor(g))}
                message={`Hi ${nameFor(g)},\n\nHere ${g.people.length === 1 ? 'is who' : 'are the people'} I would put forward for ${g.jobTitle}. For each one you can ask for an interview, pass, or ask me a question. No account is needed.`}
              />
            ) : (
              <>
                {g.people.map((p) => {
                  const text = summary[p.submittalId] ?? p.summary;
                  return (
                    <div key={p.submittalId}>
                      <label htmlFor={`summary-${p.submittalId}`} className="text-sm font-medium">
                        What {g.clientName} should know about {p.name}
                      </label>
                      <Textarea
                        id={`summary-${p.submittalId}`}
                        aria-describedby={`summary-${p.submittalId}-hint`}
                        className="mt-1"
                        rows={5}
                        maxLength={MAX_SUMMARY}
                        placeholder="Why they fit, what to check, rate, and when they can start"
                        value={text}
                        onChange={(e) =>
                          setSummary((s) => ({ ...s, [p.submittalId]: e.target.value }))
                        }
                      />
                      <p
                        id={`summary-${p.submittalId}-hint`}
                        className="mt-1 text-caption text-muted-foreground"
                      >
                        {p.held
                          ? 'Not drafted: their resume has a trust flag. Check it before you write. '
                          : ''}
                        The client reads this exactly as written. {text.length} of {MAX_SUMMARY}.
                      </p>
                      {ai && !p.held ? (
                        <RewriteNote
                          apiBase={baseUrl}
                          candidateId={p.candidateId}
                          name={p.name}
                          jobId={g.jobId}
                          jobTitle={g.jobTitle}
                          text={text}
                          onChange={(next) => setSummary((s) => ({ ...s, [p.submittalId]: next }))}
                        />
                      ) : null}
                      {p.availability && !text.includes(p.availability) ? (
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                          <p>From your call notes: “{p.availability}”</p>
                          <Button
                            variant="link"
                            disabled={spoken(text, p.availability).length > MAX_SUMMARY}
                            onClick={() =>
                              setSummary((s) => ({
                                ...s,
                                [p.submittalId]: spoken(text, p.availability!),
                              }))
                            }
                          >
                            Add it to the text<span className="sr-only"> about {p.name}</span>
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
                {g.nameDisplay === 'INITIALS' ? (
                  <p className="text-sm text-muted-foreground">
                    {g.clientName} sees people by initials only, as set on the client. Their names
                    in your text are changed to initials too.
                  </p>
                ) : null}
                <div className="flex flex-wrap items-end gap-2">
                  <div className="flex flex-col gap-1">
                    <label htmlFor={`reply-${g.key}`} className="text-sm font-medium">
                      Answer by
                    </label>
                    <input
                      id={`reply-${g.key}`}
                      type="date"
                      aria-describedby={`reply-${g.key}-hint`}
                      className={`${control} w-44`}
                      min={today.slice(0, 10)}
                      value={replyBy[g.key] ?? firstReply}
                      onChange={(e) => setReplyBy((r) => ({ ...r, [g.key]: e.target.value }))}
                    />
                    <span id={`reply-${g.key}-hint`} className="sr-only">
                      {replyByInstant(replyBy[g.key] ?? firstReply)
                        ? `The client reads: Please reply by ${replyDay(replyByInstant(replyBy[g.key] ?? firstReply)!)}.`
                        : ''}
                    </span>
                  </div>
                  <label className="sr-only" htmlFor={`contact-${g.key}`}>
                    Client contact name
                  </label>
                  <input
                    id={`contact-${g.key}`}
                    className={`${control} max-w-xs`}
                    placeholder="Client contact's name"
                    list={`contacts-${g.key}`}
                    value={nameFor(g)}
                    onChange={(e) => setContact((c) => ({ ...c, [g.key]: e.target.value }))}
                  />
                  <datalist id={`contacts-${g.key}`}>
                    {g.contacts?.map((c) => (
                      <option key={`${c.name}-${c.email}`} value={c.name} />
                    ))}
                  </datalist>
                  <Button variant="secondary" onClick={() => create(g)} disabled={busy !== null}>
                    {busy === g.key ? 'Making link…' : 'Make shortlist link'}
                  </Button>
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
