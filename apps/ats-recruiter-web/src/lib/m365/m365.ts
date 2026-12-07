import type { AiArtifact } from '@jobocate/api-sdk';

/**
 * Microsoft 365 mail (IATS-249). Pure helpers for sending approved candidate emails from the
 * recruiter's own mailbox. Unit-tested (test/m365.test.ts).
 */

export type ApprovedEmail = {
  id: string;
  kind: 'CANDIDATE_UPDATE' | 'REJECTION_EMAIL';
  text: string;
  approvedAt: string;
  sent: boolean;
};

/** Approved candidate-facing drafts, newest first. Anything else is never offered for sending. */
export function approvedEmails(
  artifacts: readonly AiArtifact[],
  sentIds: readonly string[],
): ApprovedEmail[] {
  const sent = new Set(sentIds);
  return artifacts
    .filter(
      (a): a is AiArtifact & { kind: ApprovedEmail['kind'] } =>
        (a.kind === 'CANDIDATE_UPDATE' || a.kind === 'REJECTION_EMAIL') &&
        a.status === 'APPROVED' &&
        !!a.outputText?.trim(),
    )
    .map((a) => ({
      id: a.id,
      kind: a.kind,
      text: a.outputText!.trim(),
      approvedAt: a.approvedAt ?? a.createdAt,
      sent: sent.has(a.id),
    }))
    .sort((a, b) => b.approvedAt.localeCompare(a.approvedAt));
}

export function defaultSubject(
  kind: ApprovedEmail['kind'],
  jobTitle: string | null | undefined,
): string {
  const job = jobTitle?.trim();
  if (kind === 'REJECTION_EMAIL') return job ? `Your application for ${job}` : 'Your application';
  return job ? `Update on ${job}` : 'An update on your application';
}

export function subjectProblem(subject: string): string | null {
  const s = subject.trim();
  if (!s) return 'Add a subject.';
  if (s.length > 200) return 'Keep the subject to 200 characters.';
  if (/[\r\n]/.test(s)) return 'Keep the subject on one line.';
  return null;
}

/** The server's error code in words a recruiter can act on. */
export function m365ErrorText(status: number, body: string): string {
  let code = '';
  try {
    code = (JSON.parse(body) as { error?: { code?: string } }).error?.code ?? '';
  } catch {
    code = '';
  }
  switch (code) {
    case 'M365_NOT_CONNECTED':
      return 'Connect your Microsoft 365 mailbox in Settings, then send again.';
    case 'M365_ALREADY_SENT':
      return 'This email was already sent.';
    case 'M365_NOT_SENDABLE':
      return 'Only an approved candidate email can be sent.';
    case 'M365_NOT_CONFIGURED':
      return 'Microsoft 365 is not set up for your firm yet.';
    case 'M365_STATE_INVALID':
      return 'The Microsoft sign-in link expired. Start again.';
    default:
      return status === 502
        ? 'Microsoft 365 did not accept the request. Try again.'
        : 'Something went wrong. Try again.';
  }
}
