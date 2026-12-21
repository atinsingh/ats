import type { Job } from '@jobocate/api-sdk';

/** What the job picker and Talent search need from a job, without its long texts. */
export type PickableJob = Pick<
  Job,
  | 'id'
  | 'title'
  | 'status'
  | 'skills'
  | 'location'
  | 'locationCity'
  | 'locationRegion'
  | 'organizationId'
  | 'publishedAt'
  | 'experienceMinYears'
>;

export const pickable = (j: Job): PickableJob => ({
  id: j.id,
  title: j.title,
  status: j.status,
  skills: j.skills,
  location: j.location,
  locationCity: j.locationCity,
  locationRegion: j.locationRegion,
  organizationId: j.organizationId,
  publishedAt: j.publishedAt,
  experienceMinYears: j.experienceMinYears,
});

/** Client, place and opening date: what tells two "Java Developer" orders apart. */
export function jobDetail(job: PickableJob, client?: string): string {
  const opened = job.publishedAt
    ? `opened ${new Date(job.publishedAt).toLocaleDateString('en-CA', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}`
    : null;
  const state = job.status === 'PUBLISHED' ? null : job.status.toLowerCase();
  return [state, client, job.locationCity || job.location, opened].filter(Boolean).join(', ');
}
