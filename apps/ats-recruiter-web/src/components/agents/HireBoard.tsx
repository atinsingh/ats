'use client';

import { useState } from 'react';
import { Button, Card, cn, Input, Label, Textarea } from '@jobocate/ui';

import type { AiEmployee } from '../../lib/agents/employees';
import {
  canApprove,
  COVERAGE_LABEL,
  coverageSummary,
  DEFAULT_NAMES,
  draftPlaybook,
  GUARANTEE,
  JOB_DUTIES,
  SAMPLE_ANSWERS,
  SETUP_QUESTIONS,
  type Coverage,
  type Playbook,
  type PlaybookContext,
} from '../../lib/agents/hire';

const COVERAGE_CLASS: Record<Coverage, string> = {
  does: 'bg-success-soft text-success',
  drafts: 'bg-info-soft text-info',
  'not-yet': 'bg-muted text-muted-foreground',
};

/**
 * Hire an AI Employee: three answers in one box, then a draft playbook to review and approve.
 * Nothing runs until approved, and nothing is stored yet; the page says so.
 */
export function HireBoard({
  employee,
  context,
  representative,
}: {
  employee: AiEmployee;
  context: PlaybookContext;
  representative: boolean;
}) {
  const questions = SETUP_QUESTIONS[employee.id];
  const [name, setName] = useState(DEFAULT_NAMES[employee.id]);
  const [answers, setAnswers] = useState('');
  const [playbook, setPlaybook] = useState<Playbook | null>(null);
  const [announce, setAnnounce] = useState('');
  const coverage = coverageSummary(employee.id);

  const draft = () => {
    const p = draftPlaybook(
      employee.id,
      answers,
      context,
      name.trim() || DEFAULT_NAMES[employee.id],
    );
    setPlaybook(p);
    setAnnounce(
      p.missing.length
        ? `Draft ready. ${p.missing.length} thing${p.missing.length === 1 ? '' : 's'} still missing.`
        : 'Draft ready to review. Nothing runs until you approve it.',
    );
  };

  return (
    <div className="flex flex-col gap-5">
      {representative ? (
        <p role="note" className="rounded-lg bg-info-soft px-4 py-3 text-sm text-info">
          Playbooks are not stored yet, so an approved draft lasts for this visit only. The vault
          size and calendar status come from representative data.
        </p>
      ) : null}

      {employee.id === 'ai-recruiter' ? (
        <p className="rounded-lg border border-border bg-card px-4 py-3 text-sm">
          <span className="font-semibold">Our guarantee: </span>
          {GUARANTEE}
        </p>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <Card asChild>
          <section
            id="answers"
            aria-labelledby="hire-questions"
            className="flex min-w-0 flex-col gap-4 p-5 sm:p-6"
          >
            <div>
              <h2 id="hire-questions" className="font-display text-[22px] leading-7">
                Three questions
              </h2>
              <p className="text-caption text-muted-foreground">
                Answer in one message. The draft is free and nothing goes live until you approve it.
              </p>
            </div>
            <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm">
              {questions.map((q) => (
                <li key={q.label}>
                  <span className="font-semibold">{q.label}</span>
                  <span className="block text-muted-foreground">{q.hint}</span>
                </li>
              ))}
            </ol>
            <div className="flex flex-col gap-1 text-sm">
              <Label htmlFor="hire-name" className="font-semibold">
                Name
              </Label>
              <Input
                id="hire-name"
                value={name}
                maxLength={30}
                onChange={(e) => setName(e.target.value)}
                className="max-w-xs"
              />
            </div>
            <div className="flex flex-col gap-1 text-sm">
              <Label htmlFor="hire-answers" className="font-semibold">
                Your answers
              </Label>
              <Textarea
                id="hire-answers"
                rows={6}
                value={answers}
                placeholder={SAMPLE_ANSWERS[employee.id]}
                onChange={(e) => setAnswers(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="ghost"
                className="min-h-target"
                onClick={() => setAnswers(SAMPLE_ANSWERS[employee.id])}
              >
                Use the example
              </Button>
              <Button className="min-h-target" disabled={!answers.trim()} onClick={draft}>
                Draft {employee.name}
              </Button>
            </div>
            <p role="status" className="min-h-5 text-caption text-muted-foreground">
              {announce}
            </p>
          </section>
        </Card>

        <Card asChild>
          <section
            aria-labelledby="playbook-title"
            className="flex min-w-0 flex-col gap-4 p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h2 id="playbook-title" className="font-display text-[22px] leading-7">
                {playbook
                  ? `${playbook.profile.name}, your ${playbook.profile.role}`
                  : 'Draft playbook'}
              </h2>
              {playbook ? (
                <span
                  className={cn(
                    'rounded-sm px-2 py-0.5 text-caption font-semibold',
                    playbook.status === 'approved'
                      ? 'bg-success-soft text-success'
                      : 'bg-warning-soft text-warning',
                  )}
                >
                  {playbook.status === 'approved' ? 'Approved' : 'Draft'}
                </span>
              ) : null}
            </div>
            {!playbook ? (
              <p className="text-sm text-muted-foreground">
                Answer the three questions and the draft appears here: profile, who it targets, its
                daily routine, the rules it follows and its goals.
              </p>
            ) : (
              <>
                {playbook.missing.length ? (
                  <div
                    role="alert"
                    className="rounded-lg bg-warning-soft px-4 py-3 text-sm text-warning"
                  >
                    <p className="font-semibold">Still missing</p>
                    <ul className="mt-1 list-disc pl-5">
                      {playbook.missing.map((m) => (
                        <li key={m.item}>
                          <a href={m.href} className="font-semibold underline underline-offset-4">
                            {m.item}
                          </a>
                          : {m.why}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <p className="text-sm">
                  <span className="font-semibold">Goal: </span>
                  {playbook.profile.goal}.{' '}
                  <span className="text-muted-foreground">Voice: {playbook.profile.voice}.</span>
                </p>

                <div>
                  <h3 className="mb-1 text-sm font-semibold">Targets</h3>
                  <dl className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
                    {playbook.targets.map((t) => (
                      <div key={t.label} className="contents">
                        <dt className="text-muted-foreground">{t.label}</dt>
                        <dd>{t.value}</dd>
                      </div>
                    ))}
                  </dl>
                </div>

                <div>
                  <h3 className="mb-1 text-sm font-semibold">Daily routine</h3>
                  <ul className="flex flex-col gap-1 text-sm">
                    {playbook.routine.map((r) => (
                      <li
                        key={r.task}
                        className="grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)] gap-x-4"
                      >
                        <span className="tabular-nums text-muted-foreground">{r.time}</span>
                        <span>{r.task}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <h3 className="mb-1 text-sm font-semibold">Goals</h3>
                  <ul className="flex flex-col gap-1 text-sm">
                    {playbook.goals.map((g) => (
                      <li key={g.label}>
                        {g.label}: <span className="font-semibold">{g.target}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <h3 className="mb-1 text-sm font-semibold">Rules it always follows</h3>
                  <ul className="list-disc pl-5 text-sm text-muted-foreground">
                    {playbook.rules.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                </div>

                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    variant="ghost"
                    className="min-h-target"
                    onClick={() => {
                      setPlaybook(null);
                      setAnnounce('');
                      document.getElementById('hire-answers')?.focus();
                    }}
                  >
                    Edit answers
                  </Button>
                  <Button
                    className="min-h-target"
                    disabled={playbook.status === 'approved' || !canApprove(playbook)}
                    onClick={() => {
                      setPlaybook({ ...playbook, status: 'approved' });
                      setAnnounce(
                        `${playbook.profile.name} approved for this visit. Playbooks are not stored yet.`,
                      );
                    }}
                  >
                    Approve and start
                  </Button>
                </div>
                {!canApprove(playbook) ? (
                  <p className="text-caption text-muted-foreground">
                    Fill in the missing answers before approving.
                  </p>
                ) : null}
              </>
            )}
          </section>
        </Card>
      </div>

      <Card asChild>
        <section
          aria-labelledby="coverage-title"
          className="flex min-w-0 flex-col gap-3 p-5 sm:p-6"
        >
          <div>
            <h2 id="coverage-title" className="font-display text-[22px] leading-7">
              How much of the job it does today
            </h2>
            <p className="text-caption text-muted-foreground">
              The duties of a human {employee.id === 'ai-recruiter' ? 'recruiter' : 'BD rep'}.{' '}
              {coverage.does} it does, {coverage.drafts} it drafts for you to approve, and{' '}
              {coverage.notYet} not yet, out of {coverage.total}.
            </p>
          </div>
          <ul className="flex flex-col divide-y divide-border text-sm">
            {JOB_DUTIES[employee.id].map((d) => (
              <li key={d.duty} className="flex flex-wrap items-start justify-between gap-2 py-2">
                <span className="min-w-0">
                  <span className="font-semibold">{d.duty}</span>
                  <span className="block text-muted-foreground">{d.note}</span>
                </span>
                <span
                  className={cn(
                    'shrink-0 rounded-sm px-2 py-0.5 text-caption font-semibold',
                    COVERAGE_CLASS[d.coverage],
                  )}
                >
                  {COVERAGE_LABEL[d.coverage]}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </Card>
    </div>
  );
}
