'use client';

import { useState } from 'react';
import { STATUS_TEXT, waitingCount, type Decision, type ShortlistView } from '../../../lib/shortlist/shortlist';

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
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState('');

  async function answer(submittalId: string, decision: Decision) {
    setBusy(submittalId);
    setProblem('');
    try {
      const res = await fetch('/api/shortlist/respond', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, submittalId, decision, note: notes[submittalId] ?? '' }),
      });
      const body = (await res.json().catch(() => ({}))) as ShortlistView & { error?: string };
      if (!res.ok) setProblem(body.error ?? 'Your answer was not saved. Please try again.');
      else setView(body);
    } catch {
      setProblem('We could not reach the server. Check your connection and try again.');
    } finally {
      setBusy(null);
    }
  }

  const waiting = waitingCount(view);
  return (
    <div>
      <h1 className="text-2xl font-semibold">{jobTitle ? `Shortlist for ${jobTitle}` : 'Your shortlist'}</h1>
      <p className="mt-2 text-sm text-slate-600">
        Hi {view.contactName}. {waiting === 0
          ? 'You have answered for everyone here. Thank you.'
          : `${waiting} ${waiting === 1 ? 'person is' : 'people are'} waiting for your answer. Your recruiter sees each answer straight away.`}
      </p>
      {!view.open ? (
        <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">This link is closed. Contact your recruiter.</p>
      ) : null}
      {problem ? <p role="alert" className="mt-3 text-sm text-red-700">{problem}</p> : null}
      <ul className="mt-6 flex flex-col gap-4">
        {view.people.map((p) => (
          <li key={p.submittalId} className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-semibold">{p.name}</p>
              <p className="text-xs text-slate-500">{STATUS_TEXT[p.status]}</p>
            </div>
            {p.summary ? <p className="mt-1 text-sm text-slate-700">{p.summary}</p> : null}
            {p.canAnswer ? (
              <div className="mt-4 flex flex-col gap-3">
                <label className="text-sm text-slate-700" htmlFor={`note-${p.submittalId}`}>
                  Note for your recruiter (optional)
                </label>
                <textarea
                  id={`note-${p.submittalId}`}
                  className="min-h-[64px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  maxLength={1000}
                  value={notes[p.submittalId] ?? ''}
                  onChange={(e) => setNotes((n) => ({ ...n, [p.submittalId]: e.target.value }))}
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => answer(p.submittalId, 'INTERVIEW')}
                    className="rounded-full bg-jobocate-coral px-5 py-2 text-sm font-semibold text-white hover:bg-jobocate-coralHover disabled:opacity-60"
                  >
                    Interview
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => answer(p.submittalId, 'PASS')}
                    className="rounded-full border border-slate-300 bg-white px-5 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
                  >
                    Pass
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
