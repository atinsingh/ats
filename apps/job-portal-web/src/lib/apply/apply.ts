/**
 * Rules for the public apply link, shared by the form (to explain problems early) and the server
 * route (which checks again, because the browser can't be trusted). No imports, so node --test can
 * load it directly.
 */

/** Versions of the notices shown on the apply page, recorded with each application's consent. */
export const PRIVACY_NOTICE_VERSION = 'apply-privacy-2026-12';
export const AI_NOTICE_VERSION = 'apply-ai-2026-12';

export const MAX_RESUME_BYTES = 10 * 1024 * 1024;

export const RESUME_TYPES: Record<string, string> = {
  'application/pdf': 'PDF',
  'application/msword': 'Word',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'Word',
};

/** Board labels we recognise in `?src=`; anything else still counts as the apply link. */
const JOB_BOARDS = new Set([
  'indeed',
  'linkedin',
  'glassdoor',
  'ziprecruiter',
  'monster',
  'workopolis',
  'jobbank',
  'eluta',
  'dice',
  'careerbuilder',
]);

export type ResumeSource = 'APPLY_LINK' | 'JOB_BOARD';

/**
 * Reads the `?src=` label a firm adds to the link it posts. A known board counts as a job board
 * application; any other label is kept as detail on an apply-link application.
 */
export function sourceFromParam(src: string | null | undefined): {
  source: ResumeSource;
  sourceDetail: string | null;
} {
  const label = (src ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, 64);
  if (!label) return { source: 'APPLY_LINK', sourceDetail: null };
  return { source: JOB_BOARDS.has(label) ? 'JOB_BOARD' : 'APPLY_LINK', sourceDetail: label };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isJobId(value: string): boolean {
  return UUID_RE.test(value);
}

export type ApplyFields = {
  fullName: string;
  email: string;
  phone: string;
  consent: boolean;
  resume: { name: string; type: string; size: number } | null;
};

export type ApplyErrors = Partial<Record<'fullName' | 'email' | 'phone' | 'consent' | 'resume', string>>;

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Problems with the form, by field, in plain words. Empty when it can be sent. */
export function validateApplication(f: ApplyFields): ApplyErrors {
  const errors: ApplyErrors = {};
  if (!f.fullName.trim()) errors.fullName = 'Enter your full name.';
  else if (f.fullName.trim().length > 200) errors.fullName = 'Your name is too long.';
  if (!EMAIL_RE.test(f.email.trim())) errors.email = 'Enter a valid email address.';
  if (f.phone.trim().length > 40) errors.phone = 'Your phone number is too long.';
  if (!f.resume || f.resume.size === 0) {
    errors.resume = 'Attach your resume.';
  } else if (!RESUME_TYPES[f.resume.type] && !/\.(pdf|docx?)$/i.test(f.resume.name)) {
    errors.resume = 'Your resume must be a PDF or Word file.';
  } else if (f.resume.size > MAX_RESUME_BYTES) {
    errors.resume = 'Your resume must be 10 MB or smaller.';
  }
  if (!f.consent) errors.consent = 'Please confirm you have read how your application is used.';
  return errors;
}

/** The MIME type to send for a file, from its declared type or else its extension. */
export function resumeMimeType(name: string, declared: string): string | null {
  if (RESUME_TYPES[declared]) return declared;
  const ext = name.toLowerCase().split('.').pop();
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'doc') return 'application/msword';
  if (ext === 'docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  return null;
}

/** What to tell the applicant when a backend step refuses, by HTTP status. */
export function applyFailureMessage(step: 'intake' | 'application', status: number): string {
  if (step === 'application' && status === 409) {
    return 'You have already applied for this role. The recruiter has your application.';
  }
  if (status === 413) return 'Your resume must be 10 MB or smaller.';
  if (status === 415) return 'Your resume must be a PDF or Word file.';
  if (status === 422 || status === 400) return 'Some details were not accepted. Check the form and try again.';
  return 'We could not send your application just now. Please try again in a few minutes.';
}
