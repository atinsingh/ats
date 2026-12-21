'use client';

import { useEffect, useState } from 'react';
import { TYPE_TEXT, slotsByDay, whenText, type BookingView } from '../../../../lib/interviews/interviews';

const button =
  'inline-flex min-h-11 items-center justify-center rounded-lg px-4 text-sm font-semibold disabled:opacity-50';

export function BookingForm({
  token,
  initial,
  jobTitle,
}: {
  token: string;
  initial: BookingView;
  jobTitle: string | null;
}) {
  const [view, setView] = useState(initial);
  const [timeZone, setTimeZone] = useState('America/Toronto');
  const [chosen, setChosen] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz) setTimeZone(tz);
    } catch {
      // keep the default
    }
  }, []);

  async function send(body: Record<string, unknown>) {
    setBusy(true);
    setProblem('');
    try {
      const res = await fetch('/api/interviews/book', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, ...body }),
      });
      const payload = (await res.json().catch(() => ({}))) as BookingView & { error?: string };
      if (!res.ok) {
        setProblem(payload.error ?? 'Something went wrong. Please try again.');
        return;
      }
      setView(payload);
      setChosen(null);
      setChanging(false);
      setDeclining(false);
    } catch {
      setProblem('We could not reach the server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  const heading = (
    <header>
      <p className="text-sm font-medium text-slate-500">{TYPE_TEXT[view.type]}, {view.durationMinutes} minutes</p>
      <h1 className="mt-1 text-[28px] font-semibold leading-9 tracking-[-0.017em]">{jobTitle ? `Interview for ${jobTitle}` : 'Your interview'}</h1>
      {view.location ? <p className="mt-2 text-sm text-slate-600">Where: {view.location}</p> : null}
    </header>
  );
  const alert = problem ? (
    <p role="alert" className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
      {problem}
    </p>
  ) : null;

  if (view.status === 'BOOKED' && view.bookedStart && !changing) {
    return (
      <div className="flex flex-col gap-4">
        {heading}
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-lg font-semibold">You are booked</h2>
          <p className="mt-2 text-sm">{whenText(view.bookedStart, timeZone)}</p>
          <p className="mt-2 text-sm text-slate-600">Keep this link. You can come back to it if your plans change.</p>
          {view.canChange && view.openSlots.length ? (
            <button type="button" className={`${button} mt-4 border border-slate-300 bg-white`} onClick={() => setChanging(true)}>
              Change time
            </button>
          ) : (
            <p className="mt-4 text-sm text-slate-600">To change it now, reply to the person who sent you this link.</p>
          )}
        </section>
        {alert}
      </div>
    );
  }
  if (view.status !== 'OPEN' && view.status !== 'BOOKED') {
    return (
      <div className="flex flex-col gap-4">
        {heading}
        <section className="rounded-xl border border-slate-200 bg-white p-6 text-sm">
          {view.status === 'DECLINED'
            ? 'Thanks. We told the recruiter none of these times work, and they will be in touch with others.'
            : 'This link is no longer open. The recruiter will be in touch.'}
        </section>
      </div>
    );
  }

  const days = slotsByDay(view.openSlots, timeZone);
  return (
    <div className="flex flex-col gap-4">
      {heading}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="text-lg font-semibold">{changing ? 'Choose a new time' : 'Choose a time'}</h2>
        <p className="mt-1 text-sm text-slate-600">Times are shown in your time zone ({timeZone.replace(/_/g, ' ')}).</p>
        {days.length === 0 ? (
          <p className="mt-4 text-sm">All the offered times have passed or been taken. Ask the recruiter for new ones.</p>
        ) : (
          <fieldset className="mt-4 flex flex-col gap-4">
            <legend className="sr-only">Available times</legend>
            {days.map((d) => (
              <div key={d.day}>
                <p className="text-sm font-medium">{d.day}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {d.times.map((t) => (
                    <label
                      key={t.iso}
                      className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-3 text-sm has-[:checked]:border-slate-900 has-[:checked]:bg-slate-900 has-[:checked]:text-white"
                    >
                      <input
                        type="radio"
                        name="slot"
                        className="sr-only"
                        checked={chosen === t.iso}
                        onChange={() => setChosen(t.iso)}
                      />
                      {t.label}
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </fieldset>
        )}
        <div className="mt-6 flex flex-wrap gap-2">
          <button
            type="button"
            className={`${button} bg-slate-900 text-white`}
            disabled={!chosen || busy}
            onClick={() => send({ action: 'book', start: chosen, timeZone })}
          >
            {busy ? 'Booking…' : 'Book this time'}
          </button>
          {changing ? (
            <button type="button" className={`${button} border border-slate-300 bg-white`} onClick={() => setChanging(false)}>
              Keep my time
            </button>
          ) : (
            <button
              type="button"
              className={`${button} border border-slate-300 bg-white`}
              onClick={() => setDeclining((x) => !x)}
            >
              None of these work
            </button>
          )}
        </div>
        {declining ? (
          <form
            className="mt-4 flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void send({ action: 'decline', reason });
            }}
          >
            <label className="flex flex-col gap-1 text-sm">
              <span>When suits you better? (optional)</span>
              <textarea
                className="min-h-20 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            <div>
              <button type="submit" className={`${button} border border-slate-300 bg-white`} disabled={busy}>
                Ask for other times
              </button>
            </div>
          </form>
        ) : null}
        <p className="mt-4 text-xs text-slate-500">This link expires {whenText(view.expiresAt, timeZone)}.</p>
      </section>
      {alert}
    </div>
  );
}
