'use client';

import { useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Input,
  Label,
  RadioGroup,
  RadioGroupItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '@jobocate/ui';
import type {
  InterviewFeedback,
  InterviewGuest,
  InterviewKit,
  InterviewPanelStatus,
  InterviewRecommendation,
} from '@jobocate/api-sdk';
import {
  RUBRIC_LEVELS,
  guestUrl,
  scoreText,
  scorecardProblem,
  type ScoreDraft,
} from '../../lib/interviews/platform';
import { Messages, useInterviewApi } from './useInterviewApi';

type Props = {
  baseUrl: string;
  tenantId: string;
  userId: string;
  interviewId: string;
  started: boolean;
  cancelled: boolean;
  kit: InterviewKit | null;
  initialPanel: InterviewPanelStatus;
  initialFeedback: InterviewFeedback[];
  initialGuests: InterviewGuest[];
  colleagues: { id: string; name: string }[];
  portalUrl: string | null;
};

/** Radix Select items cannot use '' as a value, so "no recommendation" has its own. */
const NO_RECOMMENDATION = 'none';
const NOT_ASSESSED = 'not-assessed';

const RECOMMENDATIONS: { value: InterviewRecommendation; label: string }[] = [
  { value: 'STRONG_HIRE', label: 'Strong yes' },
  { value: 'HIRE', label: 'Yes' },
  { value: 'NO_HIRE', label: 'No' },
  { value: 'STRONG_NO_HIRE', label: 'Strong no' },
];

/**
 * One interview: the signed-in person's scorecard (following the round's kit), the panel and who
 * has submitted, and client interviewers invited by private link. Panel members see colleagues'
 * scorecards only after submitting their own, so nobody anchors on someone else's view.
 */
export function InterviewRoom(props: Props) {
  const { baseUrl, tenantId, userId, interviewId, started, cancelled, kit, colleagues, portalUrl } =
    props;
  const api = useInterviewApi(baseUrl, tenantId, userId);
  const [panel, setPanel] = useState(props.initialPanel);
  const [feedback, setFeedback] = useState(props.initialFeedback);
  const [guests, setGuests] = useState(props.initialGuests);
  const names = useMemo(() => new Map(colleagues.map((c) => [c.id, c.name])), [colleagues]);
  const nameOf = (id?: string | null) => (id && names.get(id)) || 'Teammate';

  const onPanel = panel.interviewers.some((i) => i.userId === userId);
  const mine = feedback.find((f) => f.interviewerUserId === userId);
  const canScore = !cancelled && !mine && (onPanel || panel.interviewers.length === 0);

  async function reloadAfterSubmit() {
    const [p, f] = await Promise.all([
      api.call<InterviewPanelStatus>('reload', `/api/v1/interviews/${interviewId}/panel`),
      api.call<InterviewFeedback[]>('reload', `/api/v1/interviews/${interviewId}/feedback`),
    ]);
    if (p) setPanel(p);
    if (f) setFeedback(f);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex flex-col gap-6">
        <Messages problem={api.problem} notice={api.notice} />
        {canScore ? (
          <ScorecardForm
            kit={kit}
            started={started}
            busy={api.busy === 'submit'}
            onSubmit={async (body) => {
              const saved = await api.call<InterviewFeedback>(
                'submit',
                `/api/v1/interviews/${interviewId}/feedback`,
                {
                  method: 'POST',
                  body: JSON.stringify(body),
                },
              );
              if (!saved) return;
              await reloadAfterSubmit();
              api.setNotice('Scorecard submitted. You can now see your colleagues’ scorecards.');
            }}
          />
        ) : null}

        <Card asChild>
          <section className="flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="scorecards-title">
            <h2 id="scorecards-title" className="font-display text-lg">
              Scorecards
            </h2>
            {panel.hiddenUntilYouSubmit ? (
              <p className="text-sm text-muted-foreground">
                Colleagues’ scorecards stay hidden until you submit yours, so your view is your own.
              </p>
            ) : feedback.length === 0 ? (
              <p className="text-sm text-muted-foreground">No scorecards yet.</p>
            ) : (
              <ul className="flex flex-col gap-4">
                {feedback.map((f) => (
                  <li
                    key={f.id}
                    className="flex flex-col gap-2 border-t border-border pt-4 first:border-0 first:pt-0"
                  >
                    <p className="text-sm font-medium">
                      {f.guestLinkId
                        ? (guests.find((g) => g.id === f.guestLinkId)?.name ?? 'Client interviewer')
                        : f.interviewerUserId === userId
                          ? 'You'
                          : nameOf(f.interviewerUserId)}
                      {f.recommendation ? (
                        <span className="text-muted-foreground">
                          {' · '}
                          {RECOMMENDATIONS.find((r) => r.value === f.recommendation)?.label}
                        </span>
                      ) : null}
                    </p>
                    <dl className="grid gap-2 text-sm">
                      {f.scores.map((s) => (
                        <div key={s.area}>
                          <dt className="font-medium">
                            {kit?.focusAreas.find((a) => a.key === s.area)?.name ?? s.area}:{' '}
                            {kit ? scoreText(s.score) : (s.score ?? 'Not assessed')}
                          </dt>
                          {s.note ? (
                            <dd className="border-l-2 border-border pl-3 text-muted-foreground">
                              {s.note}
                            </dd>
                          ) : null}
                        </div>
                      ))}
                    </dl>
                    {f.summary ? <p className="text-sm">{f.summary}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </Card>
      </div>

      <div className="flex flex-col gap-6">
        <PanelCard
          panel={panel}
          colleagues={colleagues}
          nameOf={nameOf}
          userId={userId}
          busy={api.busy === 'panel'}
          onSave={async (ids) => {
            const p = await api.call<InterviewPanelStatus>(
              'panel',
              `/api/v1/interviews/${interviewId}/panel`,
              {
                method: 'PUT',
                body: JSON.stringify({ userIds: ids }),
              },
            );
            if (p) {
              setPanel(p);
              api.setNotice('Panel saved.');
            }
          }}
        />
        <GuestsCard
          guests={guests}
          portalUrl={portalUrl}
          busy={api.busy}
          onInvite={async (name, organization) => {
            const r = await api.call<{ guest: InterviewGuest; token: string }>(
              'invite',
              `/api/v1/interviews/${interviewId}/guests`,
              {
                method: 'POST',
                body: JSON.stringify({ name, organization: organization || undefined }),
              },
            );
            if (!r) return null;
            setGuests((g) => [...g, r.guest]);
            return r.token;
          }}
          onRevoke={async (id) => {
            const g = await api.call<InterviewGuest>(
              'revoke',
              `/api/v1/interviews/${interviewId}/guests/${id}/revoke`,
              {
                method: 'POST',
              },
            );
            if (g) setGuests((all) => all.map((x) => (x.id === g.id ? g : x)));
          }}
        />
      </div>
    </div>
  );
}

type SubmitBody = {
  scores?: { area: string; score: number | null; note?: string }[];
  overallScore?: number;
  recommendation?: InterviewRecommendation;
  summary?: string;
};

function ScorecardForm({
  kit,
  started,
  busy,
  onSubmit,
}: {
  kit: InterviewKit | null;
  started: boolean;
  busy: boolean;
  onSubmit: (body: SubmitBody) => Promise<void>;
}) {
  const [draft, setDraft] = useState<ScoreDraft[]>(
    () => kit?.focusAreas.map((a) => ({ area: a.key, score: null, note: '' })) ?? [],
  );
  const [overall, setOverall] = useState<number | null>(null);
  const [recommendation, setRecommendation] = useState<InterviewRecommendation | ''>('');
  const [summary, setSummary] = useState('');
  const [problem, setProblem] = useState('');
  const areaNames = useMemo(
    () => new Map(kit?.focusAreas.map((a) => [a.key, a.name]) ?? []),
    [kit],
  );

  function update(i: number, patch: Partial<ScoreDraft>) {
    setDraft((d) => d.map((x, n) => (n === i ? { ...x, ...patch } : x)));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (kit) {
      const p = scorecardProblem(draft, areaNames);
      if (p) return setProblem(p);
    } else if (overall === null && !summary.trim()) {
      return setProblem('Give an overall score or write what you saw.');
    }
    setProblem('');
    await onSubmit({
      scores: kit
        ? draft.map((d) => ({ area: d.area, score: d.score, note: d.note.trim() || undefined }))
        : undefined,
      overallScore: kit ? undefined : (overall ?? undefined),
      recommendation: recommendation || undefined,
      summary: summary.trim() || undefined,
    });
  }

  return (
    <Card asChild>
      <form
        className="flex flex-col gap-4 p-5 sm:p-6"
        onSubmit={submit}
        aria-labelledby="your-scorecard"
      >
        <div className="flex flex-col gap-1">
          <h2 id="your-scorecard" className="font-display text-lg">
            Your scorecard
          </h2>
          <p className="text-sm text-muted-foreground">
            {started
              ? 'Score what you saw and heard, with the evidence behind each score. Leave an area as not assessed if it did not come up.'
              : 'You can fill this in now. Submit once the interview has started.'}
          </p>
        </div>
        {kit ? (
          <ol className="flex flex-col gap-5">
            {kit.focusAreas.map((a, i) => (
              <li key={a.key} className="flex flex-col gap-2">
                <fieldset className="flex flex-col gap-2">
                  <legend className="text-sm font-medium">{a.name}</legend>
                  {a.description ? (
                    <p className="text-sm text-muted-foreground">{a.description}</p>
                  ) : null}
                  {a.questions.length ? (
                    <ul className="list-disc pl-5 text-sm text-muted-foreground">
                      {a.questions.map((q) => (
                        <li key={q}>{q}</li>
                      ))}
                    </ul>
                  ) : null}
                  <RadioGroup
                    aria-label={`${a.name} score`}
                    className="grid gap-2 sm:grid-cols-5"
                    value={draft[i]?.score == null ? NOT_ASSESSED : String(draft[i]?.score)}
                    onValueChange={(v) =>
                      update(i, { score: v === NOT_ASSESSED ? null : Number(v) })
                    }
                  >
                    {RUBRIC_LEVELS.map((level) => (
                      <label
                        key={level}
                        className="flex cursor-pointer flex-col gap-1 rounded-lg bg-muted p-3 text-sm has-[[data-state=checked]]:ring-2 has-[[data-state=checked]]:ring-ring"
                      >
                        <span className="flex items-center gap-2 font-medium">
                          <RadioGroupItem value={String(Number(level))} />
                          {level}
                        </span>
                        <span className="text-caption text-muted-foreground">
                          {a.rubric[level]}
                        </span>
                      </label>
                    ))}
                    <label className="flex cursor-pointer items-start gap-2 rounded-lg bg-muted p-3 text-sm has-[[data-state=checked]]:ring-2 has-[[data-state=checked]]:ring-ring">
                      <RadioGroupItem value={NOT_ASSESSED} className="mt-0.5" />
                      Not assessed
                    </label>
                  </RadioGroup>
                  <label className="flex flex-col gap-1 text-sm">
                    <span>Evidence: what they said or did</span>
                    <Textarea
                      value={draft[i]?.note ?? ''}
                      maxLength={2000}
                      onChange={(e) => update(i, { note: e.target.value })}
                    />
                  </label>
                </fieldset>
              </li>
            ))}
          </ol>
        ) : (
          <div className="flex flex-col gap-1 text-sm">
            <Label htmlFor="interviewroom-overall-score-1-">Overall score (1 to 5)</Label>
            <Select
              value={overall === null ? '' : String(overall)}
              onValueChange={(v) => setOverall(v ? Number(v) : null)}
            >
              <SelectTrigger id="interviewroom-overall-score-1-">
                <SelectValue placeholder="Choose" />
              </SelectTrigger>
              <SelectContent>
                {[1, 2, 3, 4, 5].map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        <div className="flex flex-col gap-1 text-sm">
          <Label htmlFor="interviewroom-your-recommendat">Your recommendation (optional)</Label>
          <Select
            value={recommendation || NO_RECOMMENDATION}
            onValueChange={(v) =>
              setRecommendation(v === NO_RECOMMENDATION ? '' : (v as InterviewRecommendation))
            }
          >
            <SelectTrigger id="interviewroom-your-recommendat">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_RECOMMENDATION}>No recommendation</SelectItem>
              {RECOMMENDATIONS.map((r) => (
                <SelectItem key={r.value} value={r.value}>
                  {r.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <label className="flex flex-col gap-1 text-sm">
          <span>Summary (optional)</span>
          <Textarea value={summary} maxLength={4000} onChange={(e) => setSummary(e.target.value)} />
        </label>
        {problem ? <Alert variant="destructive">{problem}</Alert> : null}
        <div>
          <Button type="submit" disabled={busy || !started}>
            {busy ? 'Submitting…' : 'Submit scorecard'}
          </Button>
        </div>
      </form>
    </Card>
  );
}

function PanelCard({
  panel,
  colleagues,
  nameOf,
  userId,
  busy,
  onSave,
}: {
  panel: InterviewPanelStatus;
  colleagues: { id: string; name: string }[];
  nameOf: (id: string) => string;
  userId: string;
  busy: boolean;
  onSave: (ids: string[]) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [chosen, setChosen] = useState<string[]>(panel.interviewers.map((i) => i.userId));
  const options = useMemo(() => {
    const known = new Map(colleagues.map((c) => [c.id, c.name]));
    for (const i of panel.interviewers)
      if (!known.has(i.userId)) known.set(i.userId, nameOf(i.userId));
    return [...known].map(([id, name]) => ({ id, name }));
  }, [colleagues, panel, nameOf]);

  return (
    <Card asChild>
      <section className="flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="panel-title">
        <div className="flex items-center justify-between gap-2">
          <h2 id="panel-title" className="font-display text-lg">
            Panel
          </h2>
          {!editing ? (
            <Button variant="ghost" onClick={() => setEditing(true)}>
              Change
            </Button>
          ) : null}
        </div>
        {editing ? (
          <form
            className="flex flex-col gap-3"
            onSubmit={async (e) => {
              e.preventDefault();
              await onSave(chosen);
              setEditing(false);
            }}
          >
            {options.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Colleague names are not available right now.
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {options.map((c) => (
                  <li key={c.id}>
                    <label className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={chosen.includes(c.id)}
                        onCheckedChange={(checked) =>
                          setChosen((x) =>
                            checked === true ? [...x, c.id] : x.filter((id) => id !== c.id),
                          )
                        }
                      />
                      {c.id === userId ? `${c.name} (you)` : c.name}
                    </label>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex gap-2">
              <Button type="submit" disabled={busy || chosen.length > 10}>
                Save panel
              </Button>
              <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </div>
            {chosen.length > 10 ? (
              <p className="text-sm text-danger">A panel has at most 10 people.</p>
            ) : null}
          </form>
        ) : panel.interviewers.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No panel yet. Anyone on the team can submit a scorecard.
          </p>
        ) : (
          <ul className="flex flex-col gap-2 text-sm">
            {panel.interviewers.map((i) => (
              <li key={i.userId} className="flex items-center justify-between gap-2">
                <span>{i.userId === userId ? 'You' : nameOf(i.userId)}</span>
                <span className="text-muted-foreground">
                  {i.submitted ? 'Submitted' : 'Not yet'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Card>
  );
}

function GuestsCard({
  guests,
  portalUrl,
  busy,
  onInvite,
  onRevoke,
}: {
  guests: InterviewGuest[];
  portalUrl: string | null;
  busy: string;
  onInvite: (name: string, organization: string) => Promise<string | null>;
  onRevoke: (id: string) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [organization, setOrganization] = useState('');
  const [link, setLink] = useState<{ who: string; url: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const active = guests.filter((g) => !g.revokedAt);

  return (
    <Card asChild>
      <section className="flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="guests-title">
        <div className="flex flex-col gap-1">
          <h2 id="guests-title" className="font-display text-lg">
            Client interviewers
          </h2>
          <p className="text-sm text-muted-foreground">
            Hiring managers at your client score on a private link, without an account. Send it to
            them yourself.
          </p>
        </div>
        {link ? (
          <div className="flex flex-col gap-2 rounded-lg bg-muted p-3 text-sm">
            <p>
              Link for {link.who}. It is shown once; copy it now.
              {!portalUrl ? ' Set NEXT_PUBLIC_JOB_PORTAL_URL to show the full address.' : ''}
            </p>
            <code className="break-all text-caption">{link.url}</code>
            <div>
              <Button
                variant="secondary"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(link.url);
                    setCopied(true);
                  } catch {
                    setCopied(false);
                  }
                }}
              >
                {copied ? 'Copied' : 'Copy link'}
              </Button>
            </div>
          </div>
        ) : null}
        {guests.length ? (
          <ul className="flex flex-col gap-2 text-sm">
            {guests.map((g) => (
              <li key={g.id} className="flex items-center justify-between gap-2">
                <span>
                  {g.name}
                  {g.organization ? (
                    <span className="text-muted-foreground"> · {g.organization}</span>
                  ) : null}
                </span>
                {g.revokedAt ? (
                  <span className="text-muted-foreground">Link turned off</span>
                ) : g.submitted ? (
                  <span className="text-muted-foreground">Submitted</span>
                ) : (
                  <Button
                    variant="ghost"
                    disabled={busy === 'revoke'}
                    onClick={() => onRevoke(g.id)}
                  >
                    Turn off link
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : null}
        {active.length < 5 ? (
          <form
            className="flex flex-col gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!name.trim()) return;
              const token = await onInvite(name.trim(), organization.trim());
              if (!token) return;
              setCopied(false);
              setLink({ who: name.trim(), url: guestUrl(portalUrl ?? '', token) });
              setName('');
              setOrganization('');
            }}
          >
            <label className="flex flex-col gap-1 text-sm">
              <span>Name</span>
              <Input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span>Organisation (optional)</span>
              <Input
                value={organization}
                maxLength={120}
                onChange={(e) => setOrganization(e.target.value)}
              />
            </label>
            <div>
              <Button
                type="submit"
                variant="secondary"
                disabled={busy === 'invite' || !name.trim()}
              >
                Create link
              </Button>
            </div>
          </form>
        ) : (
          <p className="text-sm text-muted-foreground">
            An interview can have at most 5 client interviewers.
          </p>
        )}
      </section>
    </Card>
  );
}
