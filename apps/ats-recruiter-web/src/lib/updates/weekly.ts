import type { CandidateNameDisplay, Job, SubmittalRecord } from '@jobocate/api-sdk';

import { initials } from '../names/initials.ts';

import { businessDaysBetween, FOLLOW_UP_BUSINESS_DAYS } from '../submittals/submittals.ts';

/**
 * The weekly email to a client (IATS-268), written from what happened on their orders. Pure, so what
 * a client may and may not read is tested in test/weekly-update.test.ts. It never reads pay, rates,
 * notes or anyone the firm has not sent yet.
 */

const WEEK = 7 * 86_400_000;
const REASON: Record<string, string> = {
  SKILLS: 'skills or experience',
  PAY: 'pay',
  LOCATION: 'location',
  TIMING: 'timing',
  FIT: 'fit',
};

const list = (names: string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

export type WeeklyJob = Pick<Job, 'id' | 'title' | 'status' | 'organizationId'>;
export type WeeklySubmittal = Pick<
  SubmittalRecord,
  | 'jobId'
  | 'clientId'
  | 'candidateProfileId'
  | 'status'
  | 'submittedAt'
  | 'lastClientActivityAt'
  | 'createdAt'
  | 'passReason'
>;

const SENT = ['CLIENT_REVIEWING', 'INTERVIEW', 'OFFER', 'CLIENT_PASSED'];

/**
 * People already sent to this client. The submittal says who they were sent to, which wins over the
 * client on the order: an order can have none set. Only when it says nothing does the order decide.
 */
export function sentTo<T extends WeeklySubmittal>(
  clientId: string,
  jobs: readonly WeeklyJob[],
  rows: readonly T[],
): T[] {
  const theirs = new Set(jobs.filter((j) => j.organizationId === clientId).map((j) => j.id));
  return rows.filter(
    (s) => SENT.includes(s.status) && (s.clientId ? s.clientId === clientId : theirs.has(s.jobId)),
  );
}

export function weeklyUpdate(input: {
  clientId: string;
  contact?: string | null;
  jobs: readonly WeeklyJob[];
  submittals: readonly WeeklySubmittal[];
  names: ReadonlyMap<string, string>;
  now: Date;
  /**
   * IATS-271: the client's own setting. Anything but FULL (missing, or not loaded) shows initials:
   * a draft never falls back to full names.
   */
  nameDisplay?: CandidateNameDisplay | null;
}): { subject: string; body: string } | null {
  const { clientId, contact, jobs, names, now } = input;
  const full = input.nameDisplay === 'FULL';
  // An initials-only client reads initials, except for people they asked to interview or made an
  // offer to: they know who those are by then, so full names are expected there.
  const named = (s: WeeklySubmittal) => {
    const name = names.get(s.candidateProfileId);
    if (!name) return [];
    return full || s.status === 'INTERVIEW' || s.status === 'OFFER' ? [name] : [initials(name)];
  };
  const sent = sentTo(clientId, jobs, input.submittals);
  const thisWeek = (iso?: string | null) =>
    Boolean(iso) && now.getTime() - Date.parse(iso!) < WEEK && Date.parse(iso!) <= now.getTime();
  const who = (rows: WeeklySubmittal[]) => {
    const known = rows.flatMap(named);
    const other = rows.length - known.length;
    return list(
      other
        ? [...known, `${other} ${known.length ? 'more' : other === 1 ? 'person' : 'people'}`]
        : known,
    );
  };

  const parts = jobs
    .filter((j) => j.organizationId === clientId || sent.some((s) => s.jobId === j.id))
    .flatMap((j) => {
      const mine = sent.filter((s) => s.jobId === j.id);
      const fresh = mine.filter((s) => thisWeek(s.submittedAt));
      const passed = mine.filter(
        (s) => s.status === 'CLIENT_PASSED' && thisWeek(s.lastClientActivityAt),
      );
      if (j.status !== 'PUBLISHED' && !fresh.length && !passed.length) return [];
      const lines: string[] = [];
      if (fresh.length) lines.push(`Sent to you this week: ${who(fresh)}.`);
      else if (j.status === 'PUBLISHED' && j.organizationId === clientId)
        lines.push('Nobody new this week. We are still looking.');
      const talking = mine.filter((s) => s.status === 'INTERVIEW' || s.status === 'OFFER');
      if (talking.length) lines.push(`Moving forward: ${who(talking)}.`);
      for (const [reason, word] of Object.entries(REASON)) {
        const rows = passed.filter((s) => s.passReason === reason);
        if (rows.length) lines.push(`You passed on ${who(rows)} because of ${word}.`);
      }
      const unsaid = passed.filter((s) => !s.passReason || s.passReason === 'NOT_SAID');
      if (unsaid.length) {
        lines.push(
          `You passed on ${who(unsaid)}. What was missing? It helps me send someone closer.`,
        );
      }
      const late = mine.filter((s) => {
        const since = s.lastClientActivityAt ?? s.submittedAt;
        return (
          s.status === 'CLIENT_REVIEWING' &&
          since &&
          businessDaysBetween(new Date(since), now) > FOLLOW_UP_BUSINESS_DAYS
        );
      });
      if (late.length) {
        const first = late
          .map((s) => s.submittedAt ?? s.createdAt)
          .sort()
          .at(0)!;
        lines.push(
          `Waiting for your answer${late.length === 1 ? '' : ', the first'} since ${day(first)}: ${who(late)}. Interview, pass, or a question is all I need.`,
        );
      }
      if (!lines.length) return [];
      return [`${j.title}\n${lines.map((l) => `- ${l}`).join('\n')}`];
    });
  if (!parts.length) return null;
  const hello = contact?.trim().split(/\s+/)[0];
  return {
    subject: `This week on your ${parts.length === 1 ? 'order' : `${parts.length} orders`}`,
    body: `Hi${hello ? ` ${hello}` : ''},\n\nHere is where things stand this week.\n\n${parts.join('\n\n')}\n\nHas anything changed on your side?`,
  };
}
