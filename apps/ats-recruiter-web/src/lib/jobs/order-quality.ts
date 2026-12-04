import type { Job } from '@jobocate/api-sdk';

/**
 * Job order quality check (pain 10). Plain rules, not AI: what a job order is missing before
 * recruiters spend time on it, each with the question to take back to the client. Nothing is
 * blocked; the recruiter decides. Pure and unit-tested (test/order-quality.test.ts).
 */

export type OrderGap = {
  /** "fix" weakens matching or posting; "ask" is worth one question to the client. */
  tone: 'fix' | 'ask';
  label: string;
  ask: string;
};

export type OrderCheck = { gaps: OrderGap[]; met: number; total: number };

/** A description shorter than this rarely says what the person will do. */
export const MIN_DESCRIPTION = 200;
/** Fewer must-have skills than this gives the vault ranking little to go on. */
export const MIN_SKILLS = 3;
/** A pay range whose top is more than this much above the bottom is too wide to mean much. */
export const MAX_RANGE_SPREAD = 0.5;

type JobFields = Pick<
  Job,
  | 'description'
  | 'qualifications'
  | 'employmentType'
  | 'remotePolicy'
  | 'experienceMinYears'
  | 'salaryMinCents'
  | 'salaryMaxCents'
  | 'location'
  | 'locationCity'
  | 'locationRegion'
  | 'locationCountry'
  | 'skills'
>;

const blank = (s: string | null | undefined) => !s || !s.trim();

export function checkJobOrder(job: JobFields): OrderCheck {
  const checks: (OrderGap | null)[] = [];
  const skills = (job.skills ?? []).filter((s) => s.trim());

  checks.push(
    skills.length === 0
      ? {
          tone: 'fix',
          label: 'No skills listed',
          ask: 'Which three to five skills must the person have on day one?',
        }
      : skills.length < MIN_SKILLS
        ? {
            tone: 'ask',
            label: `Only ${skills.length} skill${skills.length === 1 ? '' : 's'} listed`,
            ask: 'What else must the person already know? More must-haves sharpen the ranking.',
          }
        : null,
  );

  const lo = job.salaryMinCents ?? null;
  const hi = job.salaryMaxCents ?? null;
  checks.push(
    lo == null && hi == null
      ? {
          tone: 'fix',
          label: 'No pay range',
          ask: 'What is the pay or bill range? Candidates ask first, and a growing number of places require it on posted jobs.',
        }
      : lo != null && hi != null && lo > 0 && (hi - lo) / lo > MAX_RANGE_SPREAD
        ? {
            tone: 'ask',
            label: 'Pay range is very wide',
            ask: 'Can the client narrow the range to what they would really pay?',
          }
        : null,
  );

  checks.push(
    blank(job.location) && blank(job.locationCity) && blank(job.locationRegion) && blank(job.locationCountry) && blank(job.remotePolicy)
      ? { tone: 'fix', label: 'No location or remote policy', ask: 'Where will the person work, and how many days on site?' }
      : null,
  );

  checks.push(
    job.experienceMinYears == null
      ? { tone: 'ask', label: 'No minimum years', ask: 'How many years of relevant experience is the minimum?' }
      : null,
  );

  checks.push(
    blank(job.employmentType)
      ? { tone: 'ask', label: 'Employment type not set', ask: 'Is this contract, contract to hire, or permanent?' }
      : null,
  );

  checks.push(
    (job.description ?? '').trim().length < MIN_DESCRIPTION
      ? {
          tone: 'ask',
          label: 'Thin description',
          ask: 'What will the person do in the first 90 days, and what does success look like?',
        }
      : null,
  );

  checks.push(
    blank(job.qualifications)
      ? { tone: 'ask', label: 'No qualifications', ask: 'Are there certifications, clearances or degrees the client requires?' }
      : null,
  );

  const gaps = checks.filter((c): c is OrderGap => c !== null);
  gaps.sort((a, b) => Number(a.tone === 'ask') - Number(b.tone === 'ask'));
  return { gaps, met: checks.length - gaps.length, total: checks.length };
}

export function orderCheckSummary(c: OrderCheck): string {
  if (c.gaps.length === 0) return `All ${c.total} checks met. This order has what recruiters and the ranking need.`;
  return `${c.met} of ${c.total} checks met. Take these questions back to the client.`;
}
