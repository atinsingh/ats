'use client';

import { useMemo, useState } from 'react';
import { Badge, Button, Card, cn, Label, Textarea } from '@jobocate/ui';

import {
  buildScript,
  COVERAGE_LABEL,
  DECISION_LABEL,
  FACT_LABEL,
  formatDuration,
  STATE_LABEL,
  summarize,
  type Coverage,
  type RecruiterDecision,
  type ScreenJob,
  type ScreenState,
} from '../../lib/screen/screen';
import type { ScreenRow } from '../../lib/screen/representative';

const COVERAGE_CLASS: Record<Coverage, string> = {
  full: 'bg-success-soft text-success',
  short: 'bg-warning-soft text-warning',
  none: 'bg-muted text-muted-foreground',
};

const STATE_CLASS: Record<ScreenState, string> = {
  invited: 'bg-muted text-muted-foreground',
  booked: 'bg-info-soft text-info',
  completed: 'bg-success-soft text-success',
  declined: 'bg-muted text-muted-foreground',
  'asked-for-person': 'bg-warning-soft text-warning',
  expired: 'bg-muted text-muted-foreground',
  missed: 'bg-muted text-muted-foreground',
};

const DECISIONS: RecruiterDecision[] = ['interview', 'call-myself', 'not-now'];

/**
 * AI first-round screens: the list, what each candidate said, and the script for a new invite.
 * The summary shows quotes and how much was said for each requirement. It has no score, and
 * every next step is a recruiter's choice.
 */
export function ScreensBoard({
  job,
  screens,
  firm,
  recruiter,
  representative,
}: {
  job: ScreenJob;
  screens: ScreenRow[];
  firm: string;
  recruiter: string;
  representative: boolean;
}) {
  const [selected, setSelected] = useState(screens.find((s) => s.turns)?.id ?? screens[0]?.id);
  const [decisions, setDecisions] = useState<Record<string, RecruiterDecision>>({});
  const [custom, setCustom] = useState('Can you walk me through a production incident you led?');
  const [announce, setAnnounce] = useState('');

  const script = useMemo(() => {
    const lines = custom
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    return buildScript(job, firm, recruiter, lines);
  }, [job, firm, recruiter, custom]);
  const names = Object.fromEntries(job.requirements.map((r) => [r.id, r.requirement]));
  const row = screens.find((s) => s.id === selected);
  const summary = row?.turns
    ? summarize(script.questions, row.turns, row.ended ?? 'completed', names)
    : null;

  const decide = (id: string, d: RecruiterDecision, who: string) => {
    setDecisions((m) => ({ ...m, [id]: d }));
    setAnnounce(`${DECISION_LABEL[d]} chosen for ${who}. Saved for this visit only.`);
  };

  return (
    <div className="flex flex-col gap-5">
      <p aria-live="polite" className="sr-only">
        {announce}
      </p>
      {representative ? (
        <p role="note" className="rounded-lg bg-info-soft px-4 py-3 text-sm text-info">
          The voice service is not connected yet, so no AI calls are made. These screens and
          transcripts are representative, and decisions last for this visit only.
        </p>
      ) : null}

      <p className="rounded-lg border border-border bg-card px-4 py-3 text-sm">
        <span className="font-semibold">How it works: </span>
        The candidate chooses to talk to the AI, in their browser or by asking for a call at a time
        they pick between 8 AM and 8 PM their time. The AI says it is an AI, asks about recording,
        and offers a person at any point. It never rejects or moves anyone forward. You decide.
      </p>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.5fr)]">
        <Card asChild>
          <section
            aria-labelledby="screens-list"
            className="flex min-w-0 flex-col gap-3 p-5 sm:p-6"
          >
            <h2 id="screens-list" className="font-display text-[22px] leading-7">
              Screens for {job.title}
            </h2>
            <ul className="flex flex-col gap-2">
              {screens.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(s.id)}
                    aria-current={s.id === selected ? 'true' : undefined}
                    className={cn(
                      'flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left text-sm',
                      s.id === selected
                        ? 'border-primary bg-accent'
                        : 'border-border hover:bg-muted',
                    )}
                  >
                    <span className="min-w-0">
                      <span className="block font-semibold">{s.candidate}</span>
                      <span className="block text-caption text-muted-foreground">
                        {s.mode === 'phone' ? 'Phone call' : 'In browser'}
                        {s.when
                          ? `, ${s.when}`
                          : `, invited ${s.sentDaysAgo} day${s.sentDaysAgo === 1 ? '' : 's'} ago`}
                        {decisions[s.id] ? `. You chose: ${DECISION_LABEL[decisions[s.id]]}` : ''}
                      </span>
                    </span>
                    <Badge className={cn('shrink-0 border-0', STATE_CLASS[s.state])}>
                      {STATE_LABEL[s.state]}
                    </Badge>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </Card>

        <Card asChild>
          <section
            aria-labelledby="screen-detail"
            className="flex min-w-0 flex-col gap-4 p-5 sm:p-6"
          >
            <h2 id="screen-detail" className="font-display text-[22px] leading-7">
              {row ? row.candidate : 'Choose a screen'}
            </h2>
            {row && !summary ? (
              <p className="text-sm text-muted-foreground">
                {row.state === 'booked'
                  ? `The candidate asked for a call (${row.when ?? 'time not set'}). The AI calls only within 15 minutes of that time.`
                  : row.state === 'asked-for-person'
                    ? 'The candidate asked to speak to a person. Call them yourself.'
                    : 'Nothing said yet. The invite lasts 5 days.'}
              </p>
            ) : null}
            {row && summary ? (
              <>
                <p className="text-caption text-muted-foreground">
                  {formatDuration(summary.durationSec)} call. What they said, in their words. No
                  score.
                </p>
                {summary.needsPerson ? (
                  <p
                    role="status"
                    className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning"
                  >
                    They asked for a person. Call them yourself.
                  </p>
                ) : null}
                {summary.gaps.length ? (
                  <p className="rounded-lg bg-muted px-3 py-2 text-sm">
                    <span className="font-semibold">Not covered, ask them: </span>
                    {summary.gaps.join('; ')}
                  </p>
                ) : null}
                <ul className="flex flex-col gap-3">
                  {summary.requirements.map((r) => (
                    <li
                      key={r.requirementId}
                      className="rounded-lg border border-border p-3 text-sm"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-block font-semibold first-letter:uppercase">
                          {names[r.requirementId]}
                        </span>
                        {r.mustHave ? <Badge variant="outline">Must have</Badge> : null}
                        <Badge className={cn('border-0', COVERAGE_CLASS[r.coverage])}>
                          {COVERAGE_LABEL[r.coverage]}
                        </Badge>
                        {r.at !== undefined ? (
                          <span className="text-caption text-muted-foreground">
                            at {formatDuration(r.at)}
                          </span>
                        ) : null}
                      </div>
                      {r.quotes.map((q) => (
                        <blockquote
                          key={q}
                          className="mt-2 border-l-2 border-border pl-3 text-muted-foreground"
                        >
                          “{q}”
                        </blockquote>
                      ))}
                    </li>
                  ))}
                </ul>
                <dl className="grid gap-2 text-sm sm:grid-cols-2">
                  {summary.facts.map((f) => (
                    <div key={f.key}>
                      <dt className="font-semibold">{FACT_LABEL[f.key]}</dt>
                      <dd className="text-muted-foreground">{f.answer ?? 'Not answered'}</dd>
                    </div>
                  ))}
                </dl>
                {summary.candidateQuestions.length ? (
                  <div className="text-sm">
                    <p className="font-semibold">Their questions for you</p>
                    <ul className="list-disc pl-5 text-muted-foreground">
                      {summary.candidateQuestions.map((q) => (
                        <li key={q}>{q}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </>
            ) : null}
            {row && ['completed', 'asked-for-person'].includes(row.state) ? (
              <div className="flex flex-wrap gap-2" role="group" aria-label="Your decision">
                {DECISIONS.map((d) => (
                  <Button
                    key={d}
                    variant={decisions[row.id] === d ? 'default' : 'outline'}
                    aria-pressed={decisions[row.id] === d}
                    onClick={() => decide(row.id, d, row.candidate)}
                  >
                    {DECISION_LABEL[d]}
                  </Button>
                ))}
              </div>
            ) : null}
          </section>
        </Card>
      </div>

      <Card asChild>
        <section aria-labelledby="screen-script" className="flex min-w-0 flex-col gap-4 p-5 sm:p-6">
          <div>
            <h2 id="screen-script" className="font-display text-[22px] leading-7">
              What the AI will ask
            </h2>
            <p className="text-caption text-muted-foreground">
              Built from the job&apos;s must-haves. About {script.minutes} minutes.
            </p>
          </div>
          <div className="flex flex-col gap-1 text-sm">
            <Label htmlFor="screen-custom" className="font-semibold">
              Your own questions, one per line
            </Label>
            <Textarea
              id="screen-custom"
              rows={3}
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
            />
          </div>
          {script.refused.length ? (
            <div role="alert" className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
              <p className="font-semibold">Left out, because they ask about protected grounds:</p>
              <ul className="list-disc pl-5">
                {script.refused.map((r) => (
                  <li key={r.prompt}>
                    “{r.prompt}” ({r.ground})
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm">
            {script.questions.map((q) => (
              <li key={q.id}>
                {q.prompt}
                {q.mustHave ? (
                  <span className="text-caption text-muted-foreground"> (must have)</span>
                ) : null}
              </li>
            ))}
          </ol>
          {script.skipped.length ? (
            <p className="text-caption text-muted-foreground">
              Left out to keep the call short: {script.skipped.map((r) => r.requirement).join('; ')}
              .
            </p>
          ) : null}
        </section>
      </Card>
    </div>
  );
}
