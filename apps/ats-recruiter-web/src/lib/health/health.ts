/** Pure helpers for the Database Health Report screen (IATS-210). No value imports. */

export type HealthReport = {
  generatedAt: string;
  size: {
    people: number;
    resumes: number;
    peopleAddedLast30Days: number;
    resumesReceivedLast30Days: number;
    resumesBySource: Record<string, number>;
    summary: string;
  };
  readability: {
    peopleWithReadableResume: number;
    peopleWithOnlyUnreadable: number;
    peopleWithNoResume: number;
    topFailureReasons: Record<string, number>;
    summary: string;
  };
  duplicates: {
    sameFileUnderSeveralPeople: number;
    samePhoneDifferentNames: number;
    resumesWithHighTrustSignal: number;
    summary: string;
  };
  contactGaps: { peopleWithoutPhone: number; summary: string };
  privacy: { peoplePastRetention: number; openRequests: number; overdueRequests: number; summary: string };
};

export type Tone = 'ok' | 'warning' | 'danger' | 'neutral';

export type Fact = { label: string; value: string };

export type Section = {
  id: string;
  title: string;
  figure: string;
  figureLabel: string;
  tone: Tone;
  summary: string;
  facts: Fact[];
  href?: { url: string; label: string };
};

const n = (x: number) => new Intl.NumberFormat('en-CA').format(x);

export function percent(part: number, whole: number): string {
  return whole <= 0 ? '0%' : `${Math.round((100 * part) / whole)}%`;
}

const SOURCES: Record<string, string> = {
  APPLY_LINK: 'Apply link',
  IMPORT: 'Bulk import',
  CANDIDATE_UPLOAD: 'Candidate upload',
  EMAIL: 'Email',
  JOB_BOARD: 'Job board',
};

/** "IMPORT" reads as "Bulk import"; unknown codes become sentence case. */
export function sourceLabel(code: string): string {
  if (SOURCES[code]) return SOURCES[code];
  const words = code.toLowerCase().replace(/[_-]+/g, ' ').trim();
  return words ? words[0].toUpperCase() + words.slice(1) : 'Unknown';
}

/** Largest first, at most `limit` entries. */
export function topEntries(map: Record<string, number> | null | undefined, limit = 5): [string, number][] {
  return Object.entries(map ?? {})
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit);
}

/** The five sections of the report, in reading order, with a tone for each headline. */
export function sections(r: HealthReport): Section[] {
  const people = r.size.people;
  const readablePct = percent(r.readability.peopleWithReadableResume, people);
  const readableShare = people === 0 ? 1 : r.readability.peopleWithReadableResume / people;
  const flags = r.duplicates.sameFileUnderSeveralPeople + r.duplicates.samePhoneDifferentNames + r.duplicates.resumesWithHighTrustSignal;
  const privacyDue = r.privacy.peoplePastRetention + r.privacy.openRequests;

  return [
    {
      id: 'size',
      title: 'What you own',
      figure: n(people),
      figureLabel: people === 1 ? 'person' : 'people',
      tone: 'neutral',
      summary: r.size.summary,
      facts: [
        { label: 'Resumes', value: n(r.size.resumes) },
        { label: 'People added in 30 days', value: n(r.size.peopleAddedLast30Days) },
        ...topEntries(r.size.resumesBySource).map(([k, v]) => ({ label: `From ${sourceLabel(k).toLowerCase()}`, value: n(v) })),
      ],
    },
    {
      id: 'readability',
      title: 'Can we read and rate them',
      figure: readablePct,
      figureLabel: 'readable',
      tone: readableShare >= 0.9 ? 'ok' : readableShare >= 0.7 ? 'warning' : 'danger',
      summary: r.readability.summary,
      facts: [
        { label: 'Only unreadable files', value: n(r.readability.peopleWithOnlyUnreadable) },
        { label: 'No resume at all', value: n(r.readability.peopleWithNoResume) },
        ...topEntries(r.readability.topFailureReasons, 3).map(([k, v]) => ({ label: k, value: n(v) })),
      ],
    },
    {
      id: 'duplicates',
      title: 'Duplicates and trust flags',
      figure: n(flags),
      figureLabel: flags === 1 ? 'thing to look at' : 'things to look at',
      tone: r.duplicates.resumesWithHighTrustSignal > 0 ? 'danger' : flags > 0 ? 'warning' : 'ok',
      summary: r.duplicates.summary,
      facts: [
        { label: 'Same file, several people', value: n(r.duplicates.sameFileUnderSeveralPeople) },
        { label: 'Same phone, different names', value: n(r.duplicates.samePhoneDifferentNames) },
        { label: 'High-risk resume signals', value: n(r.duplicates.resumesWithHighTrustSignal) },
      ],
    },
    {
      id: 'contact',
      title: 'Can you reach them',
      figure: percent(Math.max(0, people - r.contactGaps.peopleWithoutPhone), people),
      figureLabel: 'have a phone number',
      tone: r.contactGaps.peopleWithoutPhone === 0 ? 'ok' : 'warning',
      summary: r.contactGaps.summary,
      facts: [{ label: 'No phone number', value: n(r.contactGaps.peopleWithoutPhone) }],
    },
    {
      id: 'privacy',
      title: 'Privacy and retention',
      figure: n(privacyDue),
      figureLabel: privacyDue === 1 ? 'item to act on' : 'items to act on',
      tone: r.privacy.overdueRequests > 0 ? 'danger' : privacyDue > 0 ? 'warning' : 'ok',
      summary: r.privacy.summary,
      facts: [
        { label: 'Past your retention rule', value: n(r.privacy.peoplePastRetention) },
        { label: 'Open requests', value: n(r.privacy.openRequests) },
        { label: 'Overdue requests', value: n(r.privacy.overdueRequests) },
      ],
    },
  ];
}

/** Status text when the report can't be loaded. */
export function healthFailureMessage(status: number): string {
  if (status === 401 || status === 403) return 'You do not have access to the database report.';
  if (status === 0) return 'The candidate service could not be reached. Try again in a minute.';
  return 'The database report could not be loaded. Try again in a minute.';
}
