/**
 * The "Submit to client" form on a candidate's application: what it may send and how the
 * service's answers read. Pure helpers, tested in test/submittal-form.test.ts.
 */

/** Ways a submittal reaches a client. Free text on the service; these are the usual ones. */
export const CHANNELS = [
  'Direct',
  'Email',
  'Beeline',
  'SAP Fieldglass',
  'VNDLY',
  'Client portal',
] as const;

/** Stages from which a person can be submitted to a client. */
const SUBMITTABLE = new Set([
  'SCREENING',
  'SHORTLISTED',
  'INTERVIEW_SCHEDULED',
  'INTERVIEWED',
  'OFFERED',
]);

export const canSubmit = (status: string) => SUBMITTABLE.has(status);

/** The firm's usual margin floor, the same 18% the service checks (IATS-237). */
export const MARGIN_FLOOR = 0.18;

/** Parses a rate field: a positive number with at most 2 decimals, or null when empty. */
export function parseRate(v: string): number | null | 'invalid' {
  const t = v.trim().replace(/^\$/, '');
  if (!t) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return 'invalid';
  const n = Number(t);
  return n > 0 ? n : 'invalid';
}

/** A line under the rates, so the recruiter sees the margin before sending. */
export function marginNote(
  bill: number | null,
  pay: number | null,
): { text: string; tone: 'ok' | 'warn' | 'danger' } | null {
  if (bill == null || pay == null) return null;
  if (pay > bill) return { text: 'Pay is above bill: this would lose money.', tone: 'danger' };
  const m = (bill - pay) / bill;
  const pct = `${Math.round(m * 1000) / 10}%`;
  return m < MARGIN_FLOOR
    ? {
        text: `Margin ${pct}, below the usual ${MARGIN_FLOOR * 100}%. It will be flagged in the Review queue.`,
        tone: 'warn',
      }
    : { text: `Margin ${pct}.`, tone: 'ok' };
}

export type SubmitError = { message: string; needsResubmitConfirm: boolean };

/** Turns the service's error envelope into words, never raw JSON. */
export function submitError(status: number, body: string): SubmitError {
  let code = '';
  let message = '';
  try {
    const parsed = JSON.parse(body) as { error?: { code?: string; message?: string } };
    code = parsed.error?.code ?? '';
    message = parsed.error?.message ?? '';
  } catch {
    // Not the error envelope.
  }
  if (code === 'SUBMITTAL_ALREADY_WITH_CLIENT') {
    return {
      message: `${message} Tick the box below once you have checked with the client.`,
      needsResubmitConfirm: true,
    };
  }
  if (code === 'SUBMITTAL_DUPLICATE')
    return {
      message: 'This application already has a submittal waiting or sent.',
      needsResubmitConfirm: false,
    };
  if (status === 403)
    return {
      message: 'Your role cannot submit candidates to clients.',
      needsResubmitConfirm: false,
    };
  if (status === 400 && message) return { message, needsResubmitConfirm: false };
  return { message: 'The submittal could not be saved. Try again.', needsResubmitConfirm: false };
}

/** The service's own words from its error envelope, or the fallback when it gave none. */
export function serviceMessage(err: unknown, fallback: string): string {
  try {
    const parsed = JSON.parse((err as { body: string }).body) as { error?: { message?: string } };
    return parsed.error?.message || fallback;
  } catch {
    return fallback;
  }
}
