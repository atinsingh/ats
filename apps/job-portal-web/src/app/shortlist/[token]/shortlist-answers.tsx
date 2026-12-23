'use client';

import { useState } from 'react';
import {
  MAX_AVAILABILITY,
  MAX_NOTE,
  PASS_REASONS,
  STATUS_TEXT,
  replyByText,
  waitingCount,
  type Decision,
  type PassReason,
  type ShortlistView,
} from '../../../lib/shortlist/shortlist';

export function ShortlistAnswers({
  token,
  initial,
  jobTitle,
}: {
  token: string;
  initial: ShortlistView;
  jobTitle: string | null;
}) {
  const [view, setView] = useState(initial);
  const [notes, setNotes] = useState<Record<string, string>>({});
  // IATS-271: times that suit them, sent only with Interview.
  const [times, setTimes] = useState<Record<string, string>>({});
  const [changing, setChanging] = useState<string | null>(null);
  // The pass is already saved by then, so leaving the page here loses nothing.
  const [why, setWhy] = useState<string | null>(null);
  const [fit, setFit] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState('');

  async function answer(submittalId: string, decision: Decision, reason?: PassReason) {
    if (decision === 'MORE_INFO' && !notes[submittalId]?.trim()) {
      setProblem('Write your question in the note first.');
      document.getElementById(`note-${submittalId}`)?.focus();
      return;
    }
    setBusy(submittalId);
    setProblem('');
    try {
      const res = await fetch('/api/shortlist/respond', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          submittalId,
          decision,
          reason,
          note: notes[submittalId] ?? '',
          ...(decision === 'INTERVIEW' ? { availability: times[submittalId] ?? '' } : {}),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as ShortlistView & { error?: string };
      if (!res.ok) setProblem(body.error ?? 'Your answer was not saved. Please try again.');
      else {
        setView(body);
        setChanging(null);
        const ask = decision === 'PASS' && !reason;
        setWhy(ask ? submittalId : null);
        setFit(false);
        // Kept while asking why: saving the reason sends the same note again.
        if (!ask) setNotes((n) => ({ ...n, [submittalId]: '' }));
        setTimes((t) => ({ ...t, [submittalId]: '' }));
      }
    } catch {
      setProblem('We could not reach the server. Check your connection and try again.');
    } finally {
      setBusy(null);
    }
  }

  const waiting = waitingCount(view);
  const replyBy = replyByText(view);
  return (
    <div>
      {view.firmName ? (
        <p className="mb-2 text-sm font-semibold text-slate-600">From {view.firmName}</p>
      ) : null}
      <h1 className="text-balance text-[28px] font-semibold leading-9 tracking-[-0.017em]">
        {jobTitle ? `Shortlist for ${jobTitle}` : 'Your shortlist'}
      </h1>
      <p className="mt-2 text-sm text-slate-600">
        Hi {view.contactName}.{' '}
        {waiting === 0
          ? 'You have answered for everyone here. Thank you.'
          : `${waiting} ${waiting === 1 ? 'person is' : 'people are'} waiting for your answer. Your recruiter sees each answer straight away.`}
      </p>
      {replyBy ? <p className="mt-2 text-sm font-semibold">{replyBy}.</p> : null}
      {!view.open ? (
        <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          This link is closed. Contact your recruiter.
        </p>
      ) : null}
      {problem ? (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {problem}
        </p>
      ) : null}
      <ul className="mt-6 flex flex-col gap-4">
        {view.people.map((p) => (
          <li key={p.submittalId} className="rounded-xl bg-jobocate-soft p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-semibold">{p.name}</p>
              <p className="text-xs text-slate-600">{STATUS_TEXT[p.status]}</p>
            </div>
            {p.summary ? (
              <p className="mt-1 whitespace-pre-line text-sm text-slate-700">{p.summary}</p>
            ) : null}
            {why === p.submittalId && p.status === 'PASSED' ? (
              <div className="mt-4 flex flex-col gap-3">
                <p className="text-sm font-semibold" role="status">
                  Your pass is saved. What was the main reason?
                </p>
                {fit ? (
                  <>
                    <label className="text-sm text-slate-700" htmlFor={`fit-${p.submittalId}`}>
                      What did not fit? For example, pace, team size or ways of working.
                    </label>
                    <textarea
                      id={`fit-${p.submittalId}`}
                      autoFocus
                      className="min-h-[64px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                      maxLength={MAX_NOTE}
                      value={notes[p.submittalId] ?? ''}
                      onChange={(e) => setNotes((n) => ({ ...n, [p.submittalId]: e.target.value }))}
                    />
                  </>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  {fit ? (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => answer(p.submittalId, 'PASS', 'FIT')}
                      className="min-h-[44px] rounded-full bg-jobocate-action px-5 py-2 text-sm font-semibold text-white hover:bg-jobocate-actionHover disabled:opacity-60"
                    >
                      Save reason
                    </button>
                  ) : (
                    PASS_REASONS.map(([reason, label]) => (
                      <button
                        key={reason}
                        type="button"
                        disabled={busy !== null}
                        onClick={() =>
                          reason === 'FIT' ? setFit(true) : answer(p.submittalId, 'PASS', reason)
                        }
                        className="min-h-[44px] rounded-full border border-jobocate-ink px-4 py-2 text-sm font-semibold text-jobocate-ink hover:bg-white disabled:opacity-60"
                      >
                        {label}
                      </button>
                    ))
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setWhy(null);
                      setFit(false);
                      setNotes((n) => ({ ...n, [p.submittalId]: '' }));
                    }}
                    className="min-h-[44px] px-2 py-2 text-sm font-semibold text-jobocate-ink underline underline-offset-4"
                  >
                    Skip
                  </button>
                </div>
              </div>
            ) : p.canAnswer &&
              (p.status === 'INTERVIEW' || p.status === 'PASSED') &&
              changing !== p.submittalId ? (
              <button
                type="button"
                onClick={() => setChanging(p.submittalId)}
                className="mt-3 min-h-[44px] text-sm font-semibold text-jobocate-ink underline underline-offset-4"
              >
                Change my answer<span className="sr-only"> about {p.name}</span>
              </button>
            ) : p.canAnswer ? (
              <div className="mt-4 flex flex-col gap-3">
                <label className="text-sm text-slate-700" htmlFor={`note-${p.submittalId}`}>
                  Note or question for your recruiter
                </label>
                <textarea
                  id={`note-${p.submittalId}`}
                  className="min-h-[64px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  maxLength={MAX_NOTE}
                  value={notes[p.submittalId] ?? ''}
                  onChange={(e) => {
                    setProblem('');
                    setNotes((n) => ({ ...n, [p.submittalId]: e.target.value }));
                  }}
                />
                <label className="text-sm text-slate-700" htmlFor={`times-${p.submittalId}`}>
                  Times that suit you for an interview (optional)
                </label>
                <textarea
                  id={`times-${p.submittalId}`}
                  aria-describedby={`times-${p.submittalId}-hint`}
                  className="-mt-2 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  maxLength={MAX_AVAILABILITY}
                  value={times[p.submittalId] ?? ''}
                  onChange={(e) => setTimes((t) => ({ ...t, [p.submittalId]: e.target.value }))}
                />
                <p id={`times-${p.submittalId}-hint`} className="-mt-2 text-xs text-slate-600">
                  For example: Tuesday or Wednesday after 2pm. Sent with Interview only.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => answer(p.submittalId, 'INTERVIEW')}
                    className="min-h-[44px] rounded-full bg-jobocate-action px-5 py-2 text-sm font-semibold text-white hover:bg-jobocate-actionHover disabled:opacity-60"
                  >
                    Interview
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => answer(p.submittalId, 'PASS')}
                    className="min-h-[44px] rounded-full border border-jobocate-ink px-5 py-2 text-sm font-semibold text-jobocate-ink hover:bg-white disabled:opacity-60"
                  >
                    Pass
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => answer(p.submittalId, 'MORE_INFO')}
                    className="min-h-[44px] rounded-full px-2 py-2 text-sm font-semibold text-jobocate-ink underline underline-offset-4 hover:bg-white disabled:opacity-60"
                  >
                    Need more info
                  </button>
                </div>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
