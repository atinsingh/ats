import type { AiArtifact, RequestAiArtifactInput } from '@jobocate/api-sdk';

/**
 * Call notes (pain 6, IATS-245). The recruiter types or pastes what was said; AI sorts it under
 * headings as a draft; the recruiter approves it before it is kept on the record. Pure and
 * unit-tested (test/call-notes.test.ts).
 */

/** Same limit as application-service (AiArtifactService.MAX_CALL_NOTES). */
export const MAX_CALL_NOTES = 8000;

export function callNotesError(notes: string): string | null {
  const t = notes.trim();
  if (!t) return 'Write what was said on the call.';
  if (t.length > MAX_CALL_NOTES) return `Keep notes under ${MAX_CALL_NOTES.toLocaleString('en-US')} characters.`;
  return null;
}

export function callNoteRequest(
  candidateId: string,
  notes: string,
  context: { applicationId?: string | null; jobId?: string | null; key: string },
): RequestAiArtifactInput {
  return {
    kind: 'CALL_NOTE',
    subjectEntityType: 'CANDIDATE_PROFILE',
    subjectEntityId: candidateId,
    relatedApplicationId: context.applicationId ?? undefined,
    relatedJobId: context.jobId ?? undefined,
    reviewRequired: true,
    inputs: { notes: notes.trim() },
    idempotencyKey: `call-note:${candidateId}:${context.key}`,
  };
}

export type CallNoteView = { id: string; at: string; text: string; state: 'approved' | 'waiting' };

/** Approved notes and ones waiting for approval, newest first. Rejected and archived are left out. */
export function callNoteViews(artifacts: readonly AiArtifact[]): CallNoteView[] {
  return artifacts
    .filter((a) => a.kind === 'CALL_NOTE' && (a.status === 'APPROVED' || a.status === 'READY_FOR_REVIEW' || a.status === 'DRAFT'))
    .map((a) => ({
      id: a.id,
      at: a.createdAt,
      text: a.outputText?.trim() || 'Sorting your notes…',
      state: a.status === 'APPROVED' ? ('approved' as const) : ('waiting' as const),
    }))
    .sort((a, b) => b.at.localeCompare(a.at));
}
