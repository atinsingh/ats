import type { InboundMail, MailDnsRecord, PassReason, SubmittalDecision } from '@jobocate/api-sdk';

/**
 * Sending submittals from the agency's own reply subdomain and capturing the client's decision
 * (IATS-273). Pure helpers, unit-tested in test/mail.test.ts. The server checks every rule again;
 * these only give the recruiter a fast, plain answer.
 */

const EMAIL = /^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$/;
const RESERVED = ['decisions', 'no-reply', 'noreply', 'postmaster', 'abuse'];

export const DECISION_LABEL: Record<'INTERVIEW' | 'PASS' | 'QUESTION' | 'OFFER' | 'OTHER', string> =
  {
    INTERVIEW: 'Wants to interview',
    PASS: 'Passed',
    QUESTION: 'Has a question',
    OFFER: 'Made an offer',
    OTHER: 'Not a decision',
  };

export const CHANNEL_LABEL: Record<SubmittalDecision['channel'], string> = {
  thread_reply: 'Reply on the thread',
  from_reply: 'Reply to your address',
  forwarded: 'Forwarded',
  phone: 'Phone',
  link: 'Shortlist link',
  other: 'Other',
};

export type DeliveryStatus = 'SENDING' | 'SENT' | 'FAILED' | 'BOUNCED';

export const DELIVERY_LABEL: Record<DeliveryStatus, string> = {
  SENDING: 'Sending',
  SENT: 'Sent',
  FAILED: 'Failed',
  BOUNCED: 'Bounced',
};

/**
 * What the submittal row says about the email from Insyght. A failed or bounced email is never
 * shown as sent and waiting for a reply.
 */
export function deliveryNote(
  status: DeliveryStatus | null | undefined,
): { text: string; tone: 'muted' | 'danger' } | null {
  switch (status) {
    case 'SENDING':
      return { text: 'Email sending', tone: 'muted' };
    case 'SENT':
      return { text: 'Email sent', tone: 'muted' };
    case 'FAILED':
      return {
        text: 'Send failed: the relay did not take it. Nothing reached the client.',
        tone: 'danger',
      };
    case 'BOUNCED':
      return { text: "Send failed: the client's mail server bounced it.", tone: 'danger' };
    default:
      return null;
  }
}

/** The status chip: a failed or bounced email reads "Send failed", never "with the client". */
export function statusLabelFor(
  s: { sendFailed?: boolean; mailDelivery?: DeliveryStatus | null },
  label: string,
): string {
  return s.sendFailed || s.mailDelivery === 'FAILED' || s.mailDelivery === 'BOUNCED'
    ? 'Send failed'
    : label;
}

/** Outbound history line: "Sent", "Sending", "Failed" or "Bounced"; inbound reads "Received". */
export function messageLabel(m: {
  direction: 'OUTBOUND' | 'INBOUND';
  deliveryStatus?: DeliveryStatus | null;
}): string {
  if (m.direction === 'INBOUND') return 'Received';
  return m.deliveryStatus ? DELIVERY_LABEL[m.deliveryStatus] : 'Sent';
}

export const SENT_QUEUED =
  'Queued: Insyght is sending it now. Its delivery shows on the submittal.';

export const ROUTE_LABEL: Record<InboundMail['route'], string> = {
  THREAD: 'Reply on the submittal thread',
  SENDER: 'Sent to your address',
  FORWARDING: 'Forwarded to decisions@',
  REVIEW: 'Not matched to a submittal',
  CALL: 'Logged call',
};

export const PURPOSE_LABEL: Record<MailDnsRecord['purpose'], string> = {
  MX: 'Replies reach Insyght',
  SPF: 'Allows the relay to send',
  DKIM: 'Signs your mail',
  DMARC: 'Tells inboxes your policy',
};

/** Lower case, no scheme, path, trailing dot or spaces. The server does the IDNA check. */
export function normaliseDomain(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/\.$/, '');
}

export function domainProblem(input: string): string | null {
  const d = normaliseDomain(input);
  if (!d) return 'Enter your agency domain, for example acme-recruiting.co.uk.';
  if (d.includes('*')) return 'Enter one domain, without a wildcard.';
  if (d.includes('@')) return 'Enter the domain only, without a name and @.';
  if (/^\d+(\.\d+){3}$/.test(d)) return 'Enter a domain name, not an IP address.';
  if (!d.includes('.') || d.split('.').some((l) => !l || l.length > 63)) {
    return 'That does not look like a domain.';
  }
  if (d.length > 240) return 'That domain is too long.';
  return null;
}

export function emailProblem(email: string, what = 'the email address'): string | null {
  const e = email.trim();
  if (!e) return `Add ${what}.`;
  if (/[\r\n,;<>]/.test(e) || !EMAIL.test(e)) return `Check ${what}.`;
  return null;
}

/** Your own address before @ on the reply subdomain. */
export function localPartProblem(local: string): string | null {
  const l = local.trim().toLowerCase();
  if (!l) return 'Choose the name before the @.';
  if (!/^[a-z0-9][a-z0-9._-]{0,39}$/.test(l)) {
    return 'Use up to 40 letters, numbers, dots, dashes or underscores, starting with a letter or number.';
  }
  if (RESERVED.includes(l) || l.startsWith('s-'))
    return 'That name is kept for Insyght. Choose another.';
  return null;
}

/** The copy of each sent submittal goes to your own mailbox on the agency's domain. */
export function copyToProblem(copyTo: string, domain: string | null): string | null {
  const bad = emailProblem(copyTo, 'your own email address');
  if (bad) return bad;
  if (!domain) return null;
  const host = copyTo.trim().toLowerCase().split('@')[1]!;
  const d = domain.toLowerCase();
  return host === d || host.endsWith(`.${d}`)
    ? null
    : `Use your own address at ${d}, where the copies of what you send go.`;
}

export type SubmittalMailDraft = {
  toEmail: string;
  toName: string;
  subject: string;
  body: string;
  attachCv: boolean;
};

/** What still has to be filled in before a preview can be asked for, or null. */
export function mailDraftProblem(d: SubmittalMailDraft): string | null {
  const to = emailProblem(d.toEmail, "the client's email address");
  if (to) return to;
  if (/[\r\n]/.test(d.toName)) return "Keep the client's name on one line.";
  const s = d.subject.trim();
  if (!s) return 'Add a subject.';
  if (s.length > 200) return 'Keep the subject to 200 characters.';
  if (/[\r\n]/.test(s)) return 'Keep the subject on one line.';
  if (!d.body.trim()) return 'Write the message to the client.';
  if (d.body.length > 20_000) return 'Keep the message under 20,000 characters.';
  return null;
}

/** The request exactly as it is shown in a preview and then sent. */
export function mailRequestOf(d: SubmittalMailDraft): SubmittalMailDraft {
  return {
    toEmail: d.toEmail.trim(),
    toName: d.toName.trim(),
    subject: d.subject.trim(),
    body: d.body,
    attachCv: d.attachCv,
  };
}

export const sameMailRequest = (a: SubmittalMailDraft, b: SubmittalMailDraft) =>
  a.toEmail === b.toEmail &&
  a.toName === b.toName &&
  a.subject === b.subject &&
  a.body === b.body &&
  a.attachCv === b.attachCv;

/** A preview the server rendered for one snapshot of the draft, with its approval token. */
export type ApprovedPreview<P extends { approvalToken: string }> = {
  requestId: number;
  request: SubmittalMailDraft;
  preview: P;
};

/**
 * Takes a preview response only if it answers the latest request and the draft has not changed
 * since: a late answer to an older request is dropped.
 */
export function acceptPreview<P extends { approvalToken: string }>(
  latestRequestId: number,
  requestId: number,
  request: SubmittalMailDraft,
  draftNow: SubmittalMailDraft,
  preview: P,
): ApprovedPreview<P> | null {
  if (requestId !== latestRequestId) return null;
  if (!sameMailRequest(request, mailRequestOf(draftNow))) return null;
  if (!preview.approvalToken) return null;
  return { requestId, request, preview };
}

/**
 * What may be sent: the previewed snapshot and its token, and only while the draft still matches
 * it. Any edit after the preview means a new preview first.
 */
export function sendPayload<P extends { approvalToken: string }>(
  approved: ApprovedPreview<P> | null,
  draftNow: SubmittalMailDraft,
): { request: SubmittalMailDraft; approvalToken: string } | null {
  if (!approved) return null;
  if (!sameMailRequest(approved.request, mailRequestOf(draftNow))) return null;
  return { request: approved.request, approvalToken: approved.preview.approvalToken };
}

export function defaultMailSubject(candidate: string, job: string): string {
  return `${candidate} for ${job}`.slice(0, 200);
}

/** The service's error code in words a recruiter can act on. */
export function mailErrorText(status: number, body: string): string {
  let code = '';
  let message = '';
  try {
    const e = (JSON.parse(body) as { error?: { code?: string; message?: string } }).error;
    code = e?.code ?? '';
    message = e?.message ?? '';
  } catch {
    code = '';
  }
  switch (code) {
    case 'MAIL_DOMAIN_NOT_VERIFIED':
      return 'Your agency domain is not verified yet. Finish the DNS setup in Settings, then send.';
    case 'MAIL_SENDER_MISSING':
      return 'Set up your sending address in Settings first.';
    case 'MAIL_NOT_CONFIGURED':
      return 'Sending from Insyght is not set up on this server yet.';
    case 'MAIL_SEND_FAILED':
      return 'The mail relay did not accept the message. Nothing was sent. Try again.';
    case 'MAIL_DOMAIN_TAKEN':
      return 'Another firm has already verified this domain.';
    case 'MAIL_DOMAIN_EXISTS':
      return 'Your firm already has a domain. Remove it first to use another.';
    case 'MAIL_SENDER_TAKEN':
      return 'A colleague already uses that address. Choose another.';
    case 'MAIL_PREVIEW_MISMATCH':
      return 'The email changed after the preview. Preview it again.';
    case 'MAIL_REVIEW_REQUIRED':
      return 'This reply needs a full review before it is confirmed.';
    case 'MAIL_ALREADY_RESOLVED':
      return 'Someone has already dealt with this reply.';
    case 'SUBMITTAL_INVALID_STATE':
      return message || 'This submittal has already moved on.';
    default:
      if (message) return message;
      return status === 403
        ? 'Only your firm’s administrators can change this.'
        : 'Something went wrong. Try again.';
  }
}

/** "High", "Medium" or "Low", for the AI's confidence in its proposal. */
export function confidenceLabel(c: number): string {
  if (c >= 0.85) return 'High';
  if (c >= 0.6) return 'Medium';
  return 'Low';
}

export type AuthWarning = null | 'failed' | 'unverified' | 'different_sender';

/** Lead-in shown with the sender checks, and the box the person ticks to confirm anyway. */
export const WARNING_TEXT: Record<
  Exclude<AuthWarning, null>,
  { lead: string; acknowledge: string }
> = {
  failed: {
    lead: 'Sender checks failed',
    acknowledge: 'The sender checks failed. I have checked this really came from the client.',
  },
  unverified: {
    lead: 'Sender could not be verified',
    acknowledge:
      'The sender could not be verified. I have checked this really came from the client.',
  },
  different_sender: {
    lead: 'This reply came from a different address than the one you sent to',
    acknowledge:
      'This reply came from a different address than the one you sent to. I have checked who sent it and that it is about this submittal.',
  },
};

const FAILED: Record<'spf' | 'dkim' | 'dmarc', readonly string[]> = {
  spf: ['fail', 'softfail', 'permerror'],
  dkim: ['fail', 'permerror'],
  dmarc: ['fail', 'permerror'],
};

/**
 * An allowlist, so it fails closed. No warning only when DMARC passed, or when the server says an
 * SPF or DKIM pass is aligned with the From domain. A known failure is "failed"; anything else
 * (neutral, temperror, none, a pass that is not aligned) is "unverified". The server's own
 * reading wins when it sent one.
 */
export function authWarning(m: Pick<InboundMail, 'auth' | 'authWarning'>): AuthWarning {
  if (m.authWarning !== undefined && m.authWarning !== null) return m.authWarning;
  const a = m.auth;
  if (!a) return 'unverified';
  const v = (x: string | undefined) => (x ?? 'none').trim().toLowerCase();
  const r = { spf: v(a.spf), dkim: v(a.dkim), dmarc: v(a.dmarc) };
  // A DMARC failure is final, whatever the alignment flag says.
  if (FAILED.dmarc.includes(r.dmarc)) return 'failed';
  if (r.dmarc === 'pass') return null;
  if (a.aligned === true && (r.spf === 'pass' || r.dkim === 'pass')) return null;
  if ((Object.keys(FAILED) as (keyof typeof FAILED)[]).some((k) => FAILED[k].includes(r[k]))) {
    return 'failed';
  }
  return 'unverified';
}

/** Short words for SPF, DKIM and DMARC. Shown as signals; a warning forces a full review. */
export function authSummary(m: Pick<InboundMail, 'auth' | 'authWarning'>): {
  text: string;
  warning: AuthWarning;
} {
  const warning = authWarning(m);
  const checks = m.auth
    ? (['spf', 'dkim', 'dmarc'] as const).map((k) => `${k.toUpperCase()} ${m.auth![k]}`).join(' · ')
    : 'No sender checks recorded';
  const lead = warning ? `${WARNING_TEXT[warning].lead}: ` : '';
  return { text: lead + checks, warning };
}

/** One click only for a reply the server marked so and that carries no sender warning. */
export const oneClickAllowed = (m: InboundMail) =>
  m.oneClick && authWarning(m) === null && m.proposalStatus === 'READY';

/** What the proposal area says, or null when there is a proposal to show. */
export function proposalNote(m: InboundMail): string | null {
  if (m.proposalStatus === 'PENDING') return 'Insyght is reading this reply…';
  if (m.proposalStatus === 'FAILED') return "Couldn't read this reply. Review it.";
  return null;
}

/** Auto-replies and bounces are never decisions. */
export function notADecision(m: InboundMail): string | null {
  if (m.bounce) return 'Bounce: the message did not reach someone. Not a decision.';
  if (m.autoSubmitted) return 'Automatic reply, such as out of office. Not a decision.';
  return null;
}

/**
 * Open replies with the ones ready for one click first, then those to review, newest first.
 * Resolved ones are left out.
 */
export function sortInbound(rows: readonly InboundMail[]): InboundMail[] {
  return rows
    .filter((m) => m.resolution === null)
    .sort(
      (a, b) =>
        Number(oneClickAllowed(b)) - Number(oneClickAllowed(a)) ||
        b.receivedAt.localeCompare(a.receivedAt),
    );
}

export type ConfirmChoice = {
  /** The person ticked that they read the sender warning. Needed only when there is one. */
  acknowledged: boolean;
  submittalId: string;
  decision: 'INTERVIEW' | 'PASS' | 'QUESTION' | '';
  passReason: string;
  note: string;
};

export function confirmProblem(m: InboundMail, c: ConfirmChoice): string | null {
  if (!m.submittalId && !c.submittalId) return 'Choose which submittal this reply is about.';
  if (!c.decision) return 'Choose what the client decided.';
  if (authWarning(m) && !c.acknowledged) {
    return 'Tick the box to confirm you checked who sent this reply.';
  }
  if (c.decision === 'PASS' && !c.passReason) {
    return "Choose why they passed. If you don't know, choose “They didn't say”.";
  }
  if (c.decision === 'PASS' && c.passReason === 'FIT' && !c.note.trim()) {
    return 'Write what did not fit, in their words.';
  }
  return null;
}

/** The proposal as starting values for the review form. A person still confirms. */
export function choiceFrom(m: InboundMail): ConfirmChoice {
  // A reply whose sender is not verified gets no head start: the person chooses from scratch.
  const d = authWarning(m) ? undefined : m.proposal?.decision;
  return {
    acknowledged: false,
    submittalId: m.submittalId ?? '',
    decision: d && d !== 'OTHER' && d !== 'OFFER' ? d : '',
    passReason: d === 'PASS' ? (m.proposal?.passReason ?? '') : '',
    note: '',
  };
}

/** The review form shows whenever one click is not allowed, or the person opened it. */
export const reviewMode = (m: InboundMail, userOpenedReview: boolean) =>
  !oneClickAllowed(m) || userOpenedReview;

/**
 * The confirm request. `viaReview` is true only when the review form was shown and submitted;
 * one click sends reviewed=false, and only for a reply that allows it. Null when it may not be sent.
 */
export function confirmBody(
  m: InboundMail,
  c: ConfirmChoice,
  viaReview: boolean,
): {
  submittalId?: string;
  decision: 'INTERVIEW' | 'PASS' | 'QUESTION';
  passReason?: PassReason;
  note?: string;
  reviewed: boolean;
  warningAcknowledged: boolean;
} | null {
  if (!viaReview && !oneClickAllowed(m)) return null;
  if (confirmProblem(m, c)) return null;
  const warned = authWarning(m) !== null;
  return {
    submittalId: m.submittalId ? undefined : c.submittalId,
    decision: c.decision as 'INTERVIEW' | 'PASS' | 'QUESTION',
    passReason: c.decision === 'PASS' ? (c.passReason as PassReason) : undefined,
    note: c.note.trim() || undefined,
    reviewed: viaReview,
    warningAcknowledged: warned && viaReview && c.acknowledged,
  };
}

export const exportHref = (apiBase: string) =>
  `${apiBase.replace(/\/$/, '')}/api/v1/mail/decisions/export.csv`;
