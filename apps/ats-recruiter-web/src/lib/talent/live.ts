import type { Job } from '@jobocate/api-sdk';

import type { SearchParts } from './talent';

/** What a job asks for, as a starting search. */

/** At most this many of a job's skills become must-haves. */
export const MAX_SKILL_GROUPS = 6;

const SENIORITY = /^(senior|sr\.?|junior|jr\.?|lead|principal|staff|intermediate)\s+/i;

/** A job's default must-haves: its title, with and without seniority, each skill, and its place. */
export function jobToParts(
  job: Pick<Job, 'title' | 'skills' | 'locationCity' | 'locationRegion' | 'location'>,
): SearchParts {
  const place =
    [job.locationCity, job.locationRegion].filter(Boolean).join(', ') || job.location || '';
  const title = job.title.trim().toLowerCase();
  return {
    titles: [...new Set([title, title.replace(SENIORITY, '')])],
    skills: (job.skills ?? [])
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, MAX_SKILL_GROUPS)
      .map((s) => [s]),
    exclude: [],
    locations: place ? [place] : [],
  };
}

const AVAILABLE: Record<string, string> = {
  IMMEDIATE: 'Now',
  TWO_WEEKS: 'In two weeks',
  ONE_MONTH: 'In a month',
  THREE_MONTHS: 'In three months',
  PASSIVE: 'Not looking',
};

/** What the person said about starting, as they said it. */
export const availabilityText = (a: string | null | undefined) =>
  (a && AVAILABLE[a]) || 'Not stated';
