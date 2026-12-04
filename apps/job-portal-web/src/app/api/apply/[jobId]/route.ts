import { NextResponse } from 'next/server';
import {
  AI_NOTICE_VERSION,
  PRIVACY_NOTICE_VERSION,
  applyFailureMessage,
  isJobId,
  resumeMimeType,
  sourceFromParam,
  validateApplication,
} from '../../../../lib/apply/apply';
import {
  createApplication,
  lookupApplyTarget,
  readApplyServerConfig,
  sendToIntake,
} from '../../../../lib/apply/server';
import { HONEYPOT_FIELD, clientAddress, createLimiter, looksScripted } from '../../../../lib/apply/limit';

export const dynamic = 'force-dynamic';

// IATS-231: one address may send a few applications in ten minutes, one email a few an hour.
const perAddress = createLimiter(5, 10 * 60_000);
const perEmail = createLimiter(3, 60 * 60_000);
const SLOW_DOWN = 'Too many applications from here in a short time. Please wait a few minutes and try again.';

/**
 * Receives a public application. Checks the form again, finds the published job (which decides
 * the firm), keeps the resume in that firm's vault with its source and consent, then creates the
 * application. Nothing here scores, rejects or contacts the applicant.
 */
export async function POST(req: Request, { params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  if (!isJobId(jobId)) return fail(404, 'This job is no longer accepting applications.');

  const cfg = readApplyServerConfig();
  if (!cfg) return fail(503, 'Applications are not open on this site yet.');

  const address = clientAddress(req.headers.get('x-forwarded-for'), req.headers.get('x-real-ip'));
  if (!perAddress.take(address)) return fail(429, SLOW_DOWN);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return fail(400, 'We could not read your application. Please try again.');
  }

  const resume = form.get('resume');
  const file = resume instanceof File && resume.size > 0 ? resume : null;
  const fields = {
    fullName: text(form, 'fullName'),
    email: text(form, 'email'),
    phone: text(form, 'phone'),
    consent: form.get('consent') === 'yes',
    resume: file ? { name: file.name, type: file.type, size: file.size } : null,
  };
  // A filled hidden field: answer as if it worked so the script learns nothing, and keep nothing.
  if (looksScripted(text(form, HONEYPOT_FIELD))) return NextResponse.json({ ok: true }, { status: 201 });

  const errors = validateApplication(fields);
  const mimeType = file ? resumeMimeType(file.name, file.type) : null;
  if (Object.keys(errors).length > 0 || !file || !mimeType) {
    return NextResponse.json(
      { error: 'Please fix the highlighted fields.', fields: errors },
      { status: 422 },
    );
  }

  if (!perEmail.take(fields.email.trim().toLowerCase())) return fail(429, SLOW_DOWN);

  const target = await lookupApplyTarget(cfg, jobId).catch(() => null);
  if (!target) return fail(404, 'This job is no longer accepting applications.');

  const { source, sourceDetail } = sourceFromParam(text(form, 'src'));
  const intake = new FormData();
  intake.set('fullName', fields.fullName.trim());
  intake.set('email', fields.email.trim());
  if (fields.phone.trim()) intake.set('phone', fields.phone.trim());
  intake.set('jobId', target.jobId);
  intake.set('source', source);
  if (sourceDetail) intake.set('sourceDetail', sourceDetail);
  intake.set('privacyNoticeVersion', PRIVACY_NOTICE_VERSION);
  intake.set('aiNoticeVersion', AI_NOTICE_VERSION);
  const agent = req.headers.get('user-agent');
  if (agent) intake.set('userAgent', agent.slice(0, 512));
  intake.set('resume', new Blob([await file.arrayBuffer()], { type: mimeType }), file.name);

  const kept = await sendToIntake(cfg, target, intake).catch(() => ({ ok: false as const, status: 502 }));
  if (!kept.ok) return fail(kept.status >= 500 ? 502 : kept.status, applyFailureMessage('intake', kept.status));

  const key = text(form, 'idempotencyKey').slice(0, 200) || null;
  const created = await createApplication(cfg, target, {
    candidateProfileId: kept.value.candidateProfileId,
    resumeId: kept.value.resumeId,
    source,
    sourceDetail,
    idempotencyKey: key,
  }).catch(() => ({ ok: false as const, status: 502 }));
  if (!created.ok) {
    return fail(
      created.status === 409 ? 409 : 502,
      applyFailureMessage('application', created.status),
    );
  }

  return NextResponse.json({ ok: true, title: target.title }, { status: 201 });
}

function text(form: FormData, name: string): string {
  const v = form.get(name);
  return typeof v === 'string' ? v : '';
}

function fail(status: number, error: string) {
  return NextResponse.json({ error }, { status });
}
