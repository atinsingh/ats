import type { EmployeeId } from './employees';

/**
 * Hiring an AI Employee: the recruiter answers three questions in one message and gets a draft
 * playbook (profile, targets, daily routine, rules, goals and what is still missing). Nothing runs
 * until a person approves the draft. Parsing is deterministic so it works without a model; a model
 * can fill the same Playbook later. Also lists the duties of the human job and how much of each
 * the AI Employee does today. Pure and unit-tested (test/hire.test.ts).
 */

export interface SetupQuestion {
  label: string;
  hint: string;
}

export const SETUP_QUESTIONS: Record<
  EmployeeId,
  readonly [SetupQuestion, SetupQuestion, SetupQuestion]
> = {
  'ai-recruiter': [
    {
      label: 'What you fill',
      hint: 'Roles and skills, seniority, and contract or permanent',
    },
    {
      label: 'Where',
      hint: 'Locations or remote, and the industries of your clients',
    },
    {
      label: 'How interviews get booked',
      hint: 'Say "use my connected calendar", paste a booking link, or "ask me"',
    },
  ],
  'ai-bd-rep': [
    { label: "Your firm's website", hint: 'It reads it for the profile and the intro wording' },
    {
      label: 'Who it should reach',
      hint: 'Job titles, industry, company size and location',
    },
    {
      label: 'How meetings get booked',
      hint: 'Say "use my connected calendar", paste a booking link, or "ask me"',
    },
  ],
};

export const SAMPLE_ANSWERS: Record<EmployeeId, string> = {
  'ai-recruiter':
    '1. Java developers, data engineers and QA analysts, mid to senior, contract and permanent 2. Toronto, Ottawa and remote in Canada; banks, insurance and healthcare 3. Use my connected calendar',
  'ai-bd-rep':
    '1. example-staffing.ca 2. IT directors and HR managers at 200-2,000 person banks, insurers and hospitals in Ontario 3. Use my connected calendar',
};

/** Splits one message into the three answers. Accepts "1. … 2. … 3. …", "1) …" or one per line. */
export function splitAnswers(text: string): [string, string, string] {
  const clean = text.replace(/\r/g, '').trim();
  const numbered = [...clean.matchAll(/(?:^|\s)([123])[.)]\s+/g)];
  if (numbered.length >= 2) {
    const out: [string, string, string] = ['', '', ''];
    numbered.forEach((m, i) => {
      const start = m.index! + m[0].length;
      const end = i + 1 < numbered.length ? numbered[i + 1]!.index! : clean.length;
      out[Number(m[1]) - 1] = clean.slice(start, end).trim();
    });
    return out;
  }
  const lines = clean
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  return [lines[0] ?? '', lines[1] ?? '', lines.slice(2).join(' ')];
}

/** "a, b and c; d" -> ["a", "b", "c", "d"], trimmed, without trailing punctuation. */
export function listItems(text: string): string[] {
  return text
    .split(/,|;|\band\b|\bor\b|\//)
    .map((s) => s.trim().replace(/[.\s]+$/, ''))
    .filter(Boolean);
}

const PLACES = [
  'remote',
  'canada',
  'usa',
  'united states',
  'ontario',
  'quebec',
  'british columbia',
  'alberta',
  'manitoba',
  'saskatchewan',
  'nova scotia',
  'new brunswick',
  'gta',
  'toronto',
  'ottawa',
  'montreal',
  'vancouver',
  'calgary',
  'edmonton',
  'winnipeg',
  'waterloo',
  'mississauga',
  'hamilton',
  'halifax',
  'new york',
  'texas',
  'california',
  'florida',
  'illinois',
  'chicago',
  'boston',
  'seattle',
  'europe',
  'uk',
  'india',
];

const isPlace = (item: string) => {
  const lower = item.toLowerCase();
  return PLACES.some((p) => new RegExp(`\\b${p}\\b`).test(lower));
};

export function findWebsite(text: string): string | undefined {
  const m = text.match(/\b((?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?)/i);
  if (!m) return undefined;
  const url = m[1]!.replace(/[.,]+$/, '');
  return url.startsWith('http') ? url : `https://${url}`;
}

/** "200-2,000 person" -> "200 to 2,000 staff". */
export function findCompanySize(text: string): string | undefined {
  const m = text.match(
    /(\d[\d,]*)\s*(?:-|–|to)\s*(\d[\d,]*)\s*(?:person|people|employees|staff)?/i,
  );
  return m ? `${m[1]} to ${m[2]} staff` : undefined;
}

export type Booking =
  | { kind: 'calendar' }
  | { kind: 'link'; link: string }
  | { kind: 'ask' }
  | { kind: 'unknown' };

export function findBooking(text: string): Booking {
  const link = text.match(/https?:\/\/\S+|\b(?:calendly\.com|cal\.com)\/\S+/i);
  if (link) {
    const raw = link[0].replace(/[.,]+$/, '');
    return { kind: 'link', link: raw.startsWith('http') ? raw : `https://${raw}` };
  }
  if (/\b(no calendar|ask me|don'?t|do not|none|manual)/i.test(text)) return { kind: 'ask' };
  if (/calendar|outlook|google|microsoft|365/i.test(text)) return { kind: 'calendar' };
  return { kind: 'unknown' };
}

export type Employment = 'contract' | 'permanent' | 'both' | 'unknown';

export function findEmployment(text: string): Employment {
  const contract = /\b(contract|temp|temporary|hourly)/i.test(text);
  const perm = /\b(perm|permanent|full[- ]time|direct hire)/i.test(text);
  if (contract && perm) return 'both';
  if (contract) return 'contract';
  if (perm) return 'permanent';
  return 'unknown';
}

export interface PlaybookContext {
  /** Whether the recruiter's Microsoft 365 or Google calendar is connected. */
  calendarConnected: boolean;
  /** People in the firm's resume vault. */
  vaultSize: number;
}

export interface Playbook {
  employee: EmployeeId;
  status: 'draft' | 'approved';
  profile: { name: string; role: string; voice: string; goal: string };
  targets: { label: string; value: string }[];
  booking: Booking;
  routine: { time: string; task: string }[];
  rules: string[];
  goals: { label: string; target: string }[];
  missing: { item: string; why: string; href: string }[];
}

export const DEFAULT_NAMES: Record<EmployeeId, string> = {
  'ai-recruiter': 'Riley',
  'ai-bd-rep': 'Jordan',
};

const BASE_RULES = [
  'Never rejects or advances a candidate. A person makes every one of those decisions.',
  "Sends nothing until you approve it, unless your firm's AI policy allows that step.",
  'Contacts only people your firm lawfully holds, with consent recorded, and stops at the first opt-out.',
  "Quiet hours: no messages before 8:00 AM or after 6:00 PM in the recipient's time zone, or on weekends.",
  'No LinkedIn automation or scraping.',
];

const EMPLOYMENT_LABEL: Record<Employment, string> = {
  contract: 'Contract',
  permanent: 'Permanent',
  both: 'Contract and permanent',
  unknown: 'Not said',
};

function bookingValue(b: Booking): string {
  switch (b.kind) {
    case 'calendar':
      return 'Offers times from your connected calendar';
    case 'link':
      return `Shares your booking link ${b.link}`;
    case 'ask':
      return 'Asks you for times';
    default:
      return 'Not said';
  }
}

/** Builds the draft playbook from the three answers. Gaps become "missing" items, never guesses. */
export function draftPlaybook(
  employee: EmployeeId,
  answersText: string,
  ctx: PlaybookContext,
  name = DEFAULT_NAMES[employee],
): Playbook {
  const [a1, a2, a3] = splitAnswers(answersText);
  const booking = findBooking(a3);
  const missing: Playbook['missing'] = [];
  const targets: Playbook['targets'] = [];
  let profile: Playbook['profile'];
  let routine: Playbook['routine'];
  let goals: Playbook['goals'];
  const rules = [...BASE_RULES];

  if (employee === 'ai-recruiter') {
    const roles = listItems(a1.replace(/\b(mid|senior|junior|intermediate|lead)\b.*$/i, '')).filter(
      (r) => !/^(contract|permanent|perm|temp)$/i.test(r),
    );
    const seniority = a1.match(
      /\b(junior|intermediate|mid|senior|lead)\b(?:\s*(?:to|-)\s*\b(junior|intermediate|mid|senior|lead)\b)?/i,
    );
    const items = listItems(a2);
    const places = items.filter(isPlace);
    const industries = items.filter((i) => !isPlace(i));
    if (roles.length) targets.push({ label: 'Roles', value: roles.join(', ') });
    else
      missing.push({
        item: 'Roles to fill',
        why: 'Answer 1 did not name any roles',
        href: '#answers',
      });
    if (seniority) targets.push({ label: 'Seniority', value: seniority[0] });
    targets.push({ label: 'Employment', value: EMPLOYMENT_LABEL[findEmployment(a1)] });
    if (places.length) targets.push({ label: 'Locations', value: places.join(', ') });
    else
      missing.push({
        item: 'Locations',
        why: 'Answer 2 did not name a place or remote',
        href: '#answers',
      });
    if (industries.length)
      targets.push({ label: 'Client industries', value: industries.join(', ') });
    targets.push({ label: 'Interviews', value: bookingValue(booking) });
    if (ctx.vaultSize === 0)
      missing.push({
        item: 'Your resume archive',
        why: 'It starts with people you already have, and the vault is empty',
        href: '/recruiter/import',
      });
    profile = {
      name,
      role: 'AI Recruiter',
      voice: 'Warm, plain and brief',
      goal: roles.length
        ? `Fill your open orders for ${roles.slice(0, 3).join(', ')}, starting with people already in your vault`
        : 'Fill your open orders, starting with people already in your vault',
    };
    routine = [
      {
        time: '7:00 AM',
        task: 'Finds people you already have for new and changed orders, with the evidence behind each match',
      },
      { time: '8:00 AM', task: 'Sends your morning digest' },
      { time: '9:00 AM', task: 'Drafts first outreach to the top matches for your approval' },
      { time: 'Every hour', task: 'Reads replies, labels them and proposes the next step' },
      { time: '1:00 PM', task: 'Builds submittal packs for people who said yes' },
      { time: '4:00 PM', task: 'Drafts a nudge to clients with no answer after 3 days' },
    ];
    goals = [
      { label: 'Ranked shortlist for every new order', target: 'Within 1 business day' },
      { label: 'Outreach drafted for the top 10 matches', target: 'Same day' },
      { label: 'Replies answered or handed to you', target: 'Within 2 business hours' },
    ];
  } else {
    const website = findWebsite(a1);
    const size = findCompanySize(a2);
    const withoutSize = a2.replace(
      /(\d[\d,]*)\s*(?:-|–|to)\s*(\d[\d,]*)\s*(?:person|people|employees|staff)?/i,
      '',
    );
    const [who = '', rest = ''] = withoutSize.split(/\bat\b/i);
    const restItems = listItems(rest.replace(/\bin\b/gi, ','));
    const places = restItems.filter(isPlace);
    const industries = restItems.filter((i) => !isPlace(i));
    if (website) targets.push({ label: 'Website', value: website });
    else
      missing.push({
        item: "Your firm's website",
        why: 'Answer 1 had no web address',
        href: '#answers',
      });
    const titles = listItems(who);
    if (titles.length) targets.push({ label: 'Job titles', value: titles.join(', ') });
    else
      missing.push({
        item: 'Who to reach',
        why: 'Answer 2 did not name job titles',
        href: '#answers',
      });
    if (industries.length) targets.push({ label: 'Industries', value: industries.join(', ') });
    if (size) targets.push({ label: 'Company size', value: size });
    if (places.length) targets.push({ label: 'Locations', value: places.join(', ') });
    targets.push({ label: 'Meetings', value: bookingValue(booking) });
    rules.push("Leaves companies owned by another desk alone and never guesses a contact's name.");
    profile = {
      name,
      role: 'AI BD Rep',
      voice: 'Confident, specific and short',
      goal: 'Win new job orders from companies hiring for skills your bench already has',
    };
    routine = [
      {
        time: '6:00 AM',
        task: 'Scans hiring signals at target companies and matches them to your bench',
      },
      { time: '8:00 AM', task: 'Sends your morning digest' },
      { time: '9:30 AM', task: 'Drafts intros to new target companies for your approval' },
      { time: 'On new email', task: 'Turns client emails into job order drafts' },
      {
        time: '3:00 PM',
        task: 'Flags assignments ending within 30 days and drafts the extension ask',
      },
    ];
    goals = [
      { label: 'New target companies found', target: '10 a week' },
      { label: 'Intros drafted', target: '10 a week' },
      { label: 'Job orders drafted from client emails', target: 'Same day' },
    ];
  }

  if (booking.kind === 'unknown')
    missing.push({
      item: 'How to book',
      why: 'Answer 3 did not say how meetings get booked',
      href: '#answers',
    });
  if (booking.kind === 'calendar' && !ctx.calendarConnected)
    missing.push({
      item: 'Calendar connection',
      why: 'You asked it to use your calendar, but none is connected',
      href: '/recruiter/settings',
    });

  return { employee, status: 'draft', profile, targets, booking, routine, rules, goals, missing };
}

/** A draft can be approved once nothing marked missing would stop it working. */
export function canApprove(p: Playbook): boolean {
  return p.missing.every((m) => m.href.startsWith('/'));
}

export type Coverage = 'does' | 'drafts' | 'not-yet';

export const COVERAGE_LABEL: Record<Coverage, string> = {
  does: 'Does it',
  drafts: 'Drafts it, you approve',
  'not-yet': 'Not yet',
};

export interface Duty {
  duty: string;
  coverage: Coverage;
  note: string;
}

/**
 * The job of a human staffing recruiter and BD rep, duty by duty, and what the AI Employee does
 * of it today. Keep in step with the product: this is shown to buyers.
 */
export const JOB_DUTIES: Record<EmployeeId, readonly Duty[]> = {
  'ai-recruiter': [
    {
      duty: 'Search the database for every new order',
      coverage: 'does',
      note: 'Re-ranks the whole vault with evidence; can add matches to a shortlist if your firm allows',
    },
    {
      duty: 'Check people are real',
      coverage: 'does',
      note: 'Trust Score and identity collisions across the vault',
    },
    {
      duty: 'Redeploy people whose assignments end',
      coverage: 'does',
      note: 'Redeploy matches on Placements',
    },
    {
      duty: 'Keep the ATS up to date',
      coverage: 'does',
      note: 'Every step is logged; submittals sync to Bullhorn when switched on',
    },
    {
      duty: 'Write and post the job ad',
      coverage: 'drafts',
      note: 'One-click posting to the careers site and social channels after approval',
    },
    {
      duty: 'Reach out to candidates',
      coverage: 'drafts',
      note: 'Personal first messages and follow-ups',
    },
    {
      duty: 'Answer replies and follow up',
      coverage: 'drafts',
      note: 'Labels replies and proposes the next step',
    },
    {
      duty: 'Build and send submittals',
      coverage: 'drafts',
      note: 'Blind resume and pack, with margin and resubmit checks',
    },
    { duty: 'Schedule interviews', coverage: 'drafts', note: 'Offers times from your calendar' },
    {
      duty: 'Keep candidates updated',
      coverage: 'drafts',
      note: 'Weekly updates for people waiting on a client',
    },
    {
      duty: 'Order background checks',
      coverage: 'drafts',
      note: 'Through Certn after you confirm; it never reads or judges the results',
    },
    {
      duty: 'Screen candidates by phone',
      coverage: 'not-yet',
      note: 'The AI first-round screen script, consent rules and summary are built; live calls wait on the voice service',
    },
    {
      duty: 'Find new people outside your database',
      coverage: 'not-yet',
      note: 'Needs a licensed data provider; no scraping',
    },
    { duty: 'Negotiate the offer', coverage: 'not-yet', note: 'Stays with a person' },
  ],
  'ai-bd-rep': [
    {
      duty: 'Check rate and margin before taking an order',
      coverage: 'does',
      note: 'Margin check and job order check',
    },
    {
      duty: 'Report on clients and revenue',
      coverage: 'does',
      note: 'Client revenue and gross profit by recruiter',
    },
    {
      duty: 'Find companies that are hiring',
      coverage: 'drafts',
      note: 'Matches hiring signals to your bench; live signals need a licensed data provider',
    },
    {
      duty: 'Write and send intros',
      coverage: 'drafts',
      note: 'With anonymised profiles from your bench',
    },
    {
      duty: 'Turn client emails into job orders',
      coverage: 'drafts',
      note: 'From email, calls and VMS alerts',
    },
    {
      duty: 'Ask for extensions before assignments end',
      coverage: 'drafts',
      note: 'Watches end dates and timesheet gaps',
    },
    {
      duty: 'Find the right contact at a company',
      coverage: 'not-yet',
      note: 'Suggests the role to contact and never guesses names; named contacts need a licensed data provider',
    },
    {
      duty: 'Follow up on intros with no reply',
      coverage: 'not-yet',
      note: 'Planned with reply handling',
    },
    { duty: 'Negotiate rates and contracts', coverage: 'not-yet', note: 'Stays with a person' },
    { duty: 'Meet clients', coverage: 'not-yet', note: 'Stays with a person' },
  ],
};

export function coverageSummary(employee: EmployeeId) {
  const duties = JOB_DUTIES[employee];
  const count = (c: Coverage) => duties.filter((d) => d.coverage === c).length;
  return {
    does: count('does'),
    drafts: count('drafts'),
    notYet: count('not-yet'),
    total: duties.length,
  };
}

/** The AI Recruiter's guarantee, as decided by the product owner (2026-12-16). */
export const GUARANTEE =
  'A ranked shortlist from your own vault for every new order within one business day, or next month is free.';

const weekday = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(at);

/**
 * When the guarantee's shortlist is due: one day after the order opened, moved past Saturday and
 * Sunday in the firm's time zone. Public holidays are not skipped yet.
 */
export function shortlistDueBy(openedAt: string, timeZone: string): string {
  let due = new Date(Date.parse(openedAt) + 86_400_000);
  while (['Sat', 'Sun'].includes(weekday(due, timeZone)))
    due = new Date(due.getTime() + 86_400_000);
  return due.toISOString();
}

export type GuaranteeState = 'met' | 'missed' | 'pending';

/** Whether one order's shortlist met the guarantee, as of `now`. */
export function guaranteeState(
  order: { openedAt: string; firstShortlistAt?: string },
  timeZone: string,
  now: Date,
): GuaranteeState {
  const due = Date.parse(shortlistDueBy(order.openedAt, timeZone));
  if (order.firstShortlistAt) return Date.parse(order.firstShortlistAt) <= due ? 'met' : 'missed';
  return now.getTime() > due ? 'missed' : 'pending';
}
