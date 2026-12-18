/**
 * Adding a person found in the database ranking to the job's pipeline. A person decides; the
 * ranking only suggests. Pure helper, tested in test/vault-add.test.ts.
 */

export type AddOutcome =
  | { kind: 'added'; applicationId: string }
  | { kind: 'already'; message: string }
  | { kind: 'failed'; message: string };

export function addOutcome(status: number, body: string): AddOutcome {
  if (status === 201 || status === 200) {
    try {
      const id = (JSON.parse(body) as { id?: string }).id;
      if (id) return { kind: 'added', applicationId: id };
    } catch {
      // fall through
    }
    return { kind: 'failed', message: 'Added, but the answer could not be read. Refresh the applicants list.' };
  }
  if (status === 409) return { kind: 'already', message: 'Already on this job.' };
  if (status === 401 || status === 403) return { kind: 'failed', message: 'You are signed out or not allowed to add people to jobs.' };
  return { kind: 'failed', message: 'Could not add them. Try again in a moment.' };
}
