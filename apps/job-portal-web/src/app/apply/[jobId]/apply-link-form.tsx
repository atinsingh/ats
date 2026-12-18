'use client';

import { useId, useMemo, useState } from 'react';
import { validateApplication, type ApplyErrors } from '../../../lib/apply/apply';
import { HONEYPOT_FIELD } from '../../../lib/apply/limit';

type Status =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'sent' }
  | { kind: 'error'; message: string };

const input =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-200';

export function ApplyLinkForm({
  jobId,
  src,
  notices = [],
}: {
  jobId: string;
  src: string;
  /** Extra AI-use notices for where the job is (IATS-242). */
  notices?: readonly string[];
}) {
  const id = useId();
  const idempotencyKey = useMemo(() => `apply-${jobId}-${randomId()}`, [jobId]);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [website, setWebsite] = useState('');
  const [errors, setErrors] = useState<ApplyErrors>({});
  const [status, setStatus] = useState<Status>({ kind: 'idle' });

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const found = validateApplication({
      fullName,
      email,
      phone,
      consent,
      resume: file ? { name: file.name, type: file.type, size: file.size } : null,
    });
    setErrors(found);
    if (Object.keys(found).length > 0 || !file) {
      setStatus({ kind: 'error', message: 'Please fix the highlighted fields.' });
      return;
    }
    setStatus({ kind: 'sending' });
    const body = new FormData();
    body.set('fullName', fullName);
    body.set('email', email);
    body.set('phone', phone);
    body.set('consent', 'yes');
    body.set('src', src);
    body.set('idempotencyKey', idempotencyKey);
    body.set('resume', file, file.name);
    body.set(HONEYPOT_FIELD, website);
    try {
      const res = await fetch(`/api/apply/${jobId}`, { method: 'POST', body });
      if (res.ok) {
        setStatus({ kind: 'sent' });
        return;
      }
      const payload = (await res.json().catch(() => ({}))) as { error?: string; fields?: ApplyErrors };
      if (payload.fields) setErrors(payload.fields);
      setStatus({ kind: 'error', message: payload.error ?? 'We could not send your application. Please try again.' });
    } catch {
      setStatus({ kind: 'error', message: 'We could not reach the server. Check your connection and try again.' });
    }
  }

  if (status.kind === 'sent') {
    return (
      <div className="mt-8 rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-emerald-900" role="status">
        <p className="text-base font-semibold">Application sent</p>
        <p className="mt-1 text-sm">
          Thank you. The recruiter has your resume and will be in touch if there is a fit. You can
          ask them at any time to see or delete what you sent.
        </p>
      </div>
    );
  }

  return (
    <form className="mt-8 space-y-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6" onSubmit={onSubmit} noValidate>
      {/* Hidden from people and screen readers; scripts that fill every box fill this too. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor={`${id}-website`}>Website</label>
        <input id={`${id}-website`} tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
      </div>
      <Field id={`${id}-name`} label="Full name" error={errors.fullName}>
        <input id={`${id}-name`} className={input} value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" aria-invalid={!!errors.fullName} />
      </Field>
      <Field id={`${id}-email`} label="Email" error={errors.email}>
        <input id={`${id}-email`} type="email" className={input} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" aria-invalid={!!errors.email} />
      </Field>
      <Field id={`${id}-phone`} label="Phone (optional)" error={errors.phone}>
        <input id={`${id}-phone`} type="tel" className={input} value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" />
      </Field>
      <Field id={`${id}-resume`} label="Resume (PDF or Word, up to 10 MB)" error={errors.resume}>
        <input
          id={`${id}-resume`}
          type="file"
          accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          className="block w-full text-sm file:mr-3 file:rounded-full file:border-0 file:bg-slate-900 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-white"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setErrors((prev) => ({ ...prev, resume: undefined }));
          }}
          aria-invalid={!!errors.resume}
        />
      </Field>

      <section className="rounded-xl bg-slate-50 p-4 text-sm text-slate-700" aria-labelledby={`${id}-notice`}>
        <h2 id={`${id}-notice`} className="font-semibold text-slate-900">How your application is used</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Your details and resume go to the recruiting firm for this job and for other roles they think may suit you.</li>
          <li>The firm keeps them only as long as its retention policy allows. You can ask the firm to see, correct or delete them at any time.</li>
          <li>AI helps the recruiter read and compare applications. A person reviews every application and makes every decision. AI never rejects you on its own.</li>
          {notices.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </section>

      <div>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4" checked={consent} onChange={(e) => setConsent(e.target.checked)} aria-invalid={!!errors.consent} />
          <span>I have read how my application is used and agree to send it.</span>
        </label>
        {errors.consent ? <p className="mt-1 text-sm text-red-700">{errors.consent}</p> : null}
      </div>

      {status.kind === 'error' ? (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
          {status.message}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={status.kind === 'sending'}
        className="w-full rounded-full bg-slate-900 px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-700 disabled:opacity-60 sm:w-auto"
      >
        {status.kind === 'sending' ? 'Sending…' : 'Send application'}
      </button>
    </form>
  );
}

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium text-slate-800">
        {label}
      </label>
      {children}
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
    </div>
  );
}

function randomId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return Math.random().toString(36).slice(2);
}
