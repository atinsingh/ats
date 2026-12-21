import { JobocateHttpError, type NextStepSubject } from '@jobocate/api-sdk';

import { colleagueName } from '../colleagues/colleagues';
import { loadColleagueNames } from '../colleagues/names';
import type { RecruiterConfig } from '../recruiter-config';
import { idsToLookUp } from '../submittals/live';
import { recruiterClient } from '../submittals/names';
import { canHandOver, type Holder, type StepRow } from './steps';

/** hidden: this person's role has no next steps. failed: they could not be read. */
export type Loaded<T> = T | 'hidden' | 'failed';

/** shortcut: names the 50 most overdue people and clients; the rest say "Open the profile". */
const NAMES = 50;

const problem = (e: unknown) =>
  e instanceof JobocateHttpError && e.status === 403 ? ('hidden' as const) : ('failed' as const);

export async function loadMySteps(
  cfg: RecruiterConfig,
  today: string,
): Promise<Loaded<{ due: StepRow[]; later: number }>> {
  if (!cfg.applicationServiceUrl) return 'hidden';
  try {
    const mine = await recruiterClient(cfg, cfg.applicationServiceUrl).nextSteps.mine(today);
    const people = cfg.candidateServiceUrl ? recruiterClient(cfg, cfg.candidateServiceUrl) : null;
    const jobs = cfg.jobServiceUrl ? recruiterClient(cfg, cfg.jobServiceUrl) : null;
    const names = new Map<string, string>();
    await Promise.all(
      idsToLookUp(
        mine.due.map((s) => `${s.subjectType}:${s.subjectId}`),
        NAMES,
      ).map(async (key) => {
        const [type, id] = key.split(':') as [NextStepSubject, string];
        const name = await (
          type === 'CLIENT'
            ? jobs?.clients.get(id).then((c) => c.name)
            : people?.recruiterCandidates.get(id).then((c) => c.fullName)
        )?.catch(() => undefined);
        if (name) names.set(key, name);
      }),
    );
    return {
      due: mine.due.map((s) => ({ ...s, about: names.get(`${s.subjectType}:${s.subjectId}`) })),
      later: mine.later,
    };
  } catch (e) {
    return problem(e);
  }
}

export async function loadStepsAbout(
  cfg: RecruiterConfig,
  type: NextStepSubject,
  id: string,
): Promise<Loaded<StepRow[]>> {
  if (!cfg.applicationServiceUrl) return 'hidden';
  try {
    const [rows, names] = await Promise.all([
      recruiterClient(cfg, cfg.applicationServiceUrl).nextSteps.about(type, id),
      loadColleagueNames(cfg),
    ]);
    const who = (user: string) =>
      user === cfg.recruiterUserId ? 'You' : (names.get(user) ?? 'A former colleague');
    return rows.map((r) => ({ ...r, owner: who(r.doneAt && r.doneBy ? r.doneBy : r.ownerUserId) }));
  } catch (e) {
    return problem(e);
  }
}

/** Whose steps this person may hand over, and to whom. Null when there is nothing to offer. */
export async function loadHandover(
  cfg: RecruiterConfig,
  admin: boolean,
): Promise<{ from: Holder[]; to: { id: string; name: string }[] } | null> {
  if (!cfg.applicationServiceUrl || !cfg.authServiceUrl) return null;
  try {
    const [holders, colleagues] = await Promise.all([
      recruiterClient(cfg, cfg.applicationServiceUrl).nextSteps.holders(),
      recruiterClient(cfg, cfg.authServiceUrl).colleagues.list(),
    ]);
    const name = new Map(colleagues.map((c) => [c.id, colleagueName(c)]));
    const from = canHandOver(
      holders.map((h) => ({ ...h, name: name.get(h.userId) ?? 'A former colleague' })),
      cfg.recruiterUserId,
      admin,
    );
    // Hiring managers cannot open next steps, so work must not be handed to them.
    const to = colleagues
      .filter((c) => c.roles.some((r) => r === 'RECRUITER' || r === 'TENANT_ADMIN'))
      .map((c) => ({ id: c.id, name: colleagueName(c) }));
    return from.length && to.length ? { from, to } : null;
  } catch {
    return null;
  }
}
