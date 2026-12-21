'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  TYPE_TEXT,
  guestScoreProblem,
  whenText,
  type GuestView,
  type Recommendation,
  type ScoreDraft,
} from '../../../../lib/interviews/interviews';

const button =
  'inline-flex min-h-11 items-center justify-center rounded-lg px-4 text-sm font-semibold disabled:opacity-50';
const box = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
const LEVELS = ['1', '2', '3', '4'] as const;
const RECS: { value: Recommendation; label: string }[] = [
  { value: 'STRONG_HIRE', label: 'Strong yes' },
  { value: 'HIRE', label: 'Yes' },
  { value: 'NO_HIRE', label: 'No' },
  { value: 'STRONG_NO_HIRE', label: 'Strong no' },
];

export function GuestScorecardForm({
  token,
  initial,
  jobTitle,
}: {
  token: string;
  initial: GuestView;
  jobTitle: string | null;
}) {
  const [view, setView] = useState(initial);
  const areas = useMemo(() => view.focusAreas ?? [], [view.focusAreas]);
  const names = useMemo(() => new Map(areas.map((a) => [a.key, a.name])), [areas]);
  const [draft, setDraft] = useState<ScoreDraft[]>(() => areas.map((a) => ({ area: a.key, score: null, note: '' })));
  const [overall, setOverall] = useState<number | null>(null);
  const [rec, setRec] = useState<Recommendation | ''>('');
  const [summary, setSummary] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [timeZone, setTimeZone] = useState('America/Toronto');

  useEffect(() => {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz) setTimeZone(tz);
    } catch {
      // keep the default
    }
  }, []);

  function update(i: number, patch: Partial<ScoreDraft>) {
    setDraft((d) => d.map((x, n) => (n === i ? { ...x, ...patch } : x)));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const p = areas.length
      ? guestScoreProblem(draft, names)
      : overall === null && !summary.trim()
        ? 'Give an overall score or write what you saw.'
        : null;
    if (p) return setProblem(p);
    setBusy(true);
    setProblem('');
    try {
      const res = await fetch('/api/interviews/score', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          scores: areas.length
            ? draft.map((d) => ({ area: d.area, score: d.score, note: d.note.trim() || undefined }))
            : undefined,
          overallScore: areas.length ? undefined : overall ?? undefined,
          recommendation: rec || undefined,
          summary: summary.trim() || undefined,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as GuestView & { error?: string };
      if (!res.ok) setProblem(payload.error ?? 'Something went wrong. Please try again.');
      else setView(payload);
    } catch {
      setProblem('We could not reach the server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  const heading = (
    <header>
      <p className="text-sm font-medium text-slate-500">
        {view.kitName ?? TYPE_TEXT[view.type]} · {whenText(view.scheduledStart, timeZone)}
      </p>
      <h1 className="mt-1 text-[28px] font-semibold leading-9 tracking-[-0.017em]">{jobTitle ? `Scorecard: ${jobTitle}` : 'Interview scorecard'}</h1>
      <p className="mt-2 text-sm text-slate-600">
        For {view.guestName}. Your scorecard goes to the recruiting team. Other interviewers’ scores are not shown here.
      </p>
    </header>
  );

  if (view.submitted) {
    return (
      <div className="flex flex-col gap-4">
        {heading}
        <section className="rounded-xl border border-slate-200 bg-white p-6 text-sm">
          Thank you. Your scorecard was sent. You can close this page.
        </section>
      </div>
    );
  }
  if (!view.canSubmit) {
    return (
      <div className="flex flex-col gap-4">
        {heading}
        <section className="rounded-xl border border-slate-200 bg-white p-6 text-sm">
          {view.status === 'CANCELLED'
            ? 'This interview was cancelled, so there is nothing to score.'
            : Date.parse(view.scheduledStart) > Date.now()
              ? 'You can send your scorecard once the interview starts. Keep this link.'
              : 'This link is closed. Contact the recruiter if you still need to send feedback.'}
        </section>
      </div>
    );
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={submit}>
      {heading}
      {areas.map((a, i) => (
        <fieldset key={a.key} className="rounded-xl border border-slate-200 bg-white p-6">
          <legend className="sr-only">{a.name}</legend>
          <h2 className="text-lg font-semibold">{a.name}</h2>
          {a.description ? <p className="mt-1 text-sm text-slate-600">{a.description}</p> : null}
          {a.questions.length ? (
            <ul className="mt-2 list-disc pl-5 text-sm text-slate-600">
              {a.questions.map((q) => (
                <li key={q}>{q}</li>
              ))}
            </ul>
          ) : null}
          <div className="mt-4 grid gap-2 sm:grid-cols-5">
            {LEVELS.map((level) => (
              <label
                key={level}
                className="flex cursor-pointer flex-col gap-1 rounded-lg border border-slate-200 p-3 text-sm has-[:checked]:border-slate-900"
              >
                <span className="flex items-center gap-2 font-semibold">
                  <input
                    type="radio"
                    name={`score-${a.key}`}
                    checked={draft[i]?.score === Number(level)}
                    onChange={() => update(i, { score: Number(level) })}
                  />
                  {level}
                </span>
                <span className="text-xs text-slate-600">{a.rubric[level]}</span>
              </label>
            ))}
            <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 p-3 text-sm has-[:checked]:border-slate-900">
              <input
                type="radio"
                name={`score-${a.key}`}
                checked={draft[i]?.score === null}
                onChange={() => update(i, { score: null })}
              />
              Not assessed
            </label>
          </div>
          <label className="mt-4 flex flex-col gap-1 text-sm">
            <span>What they said or did</span>
            <textarea
              className={`${box} min-h-20`}
              maxLength={2000}
              value={draft[i]?.note ?? ''}
              onChange={(e) => update(i, { note: e.target.value })}
            />
          </label>
        </fieldset>
      ))}
      <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-6">
        {areas.length === 0 ? (
          <label className="flex flex-col gap-1 text-sm">
            <span>Overall score (1 to 5)</span>
            <select className={box} value={overall ?? ''} onChange={(e) => setOverall(e.target.value ? Number(e.target.value) : null)}>
              <option value="">Choose</option>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="flex flex-col gap-1 text-sm">
          <span>Your recommendation (optional)</span>
          <select className={box} value={rec} onChange={(e) => setRec(e.target.value as Recommendation | '')}>
            <option value="">No recommendation</option>
            {RECS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span>Summary (optional)</span>
          <textarea className={`${box} min-h-20`} maxLength={4000} value={summary} onChange={(e) => setSummary(e.target.value)} />
        </label>
        {problem ? (
          <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
            {problem}
          </p>
        ) : null}
        <div>
          <button type="submit" className={`${button} bg-slate-900 text-white`} disabled={busy}>
            {busy ? 'Sending…' : 'Send scorecard'}
          </button>
        </div>
      </section>
    </form>
  );
}
