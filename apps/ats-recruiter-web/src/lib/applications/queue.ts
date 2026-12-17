/**
 * Application review queue state (IATS-257): views, filters, ordering, selection and the URL that
 * holds them, so a deep link, a reload or browser Back lands on the same place. Pure functions.
 */

export type Stage =
  | 'APPLIED'
  | 'SCREENING'
  | 'SHORTLISTED'
  | 'INTERVIEW_SCHEDULED'
  | 'INTERVIEWED'
  | 'OFFERED'
  | 'HIRED'
  | 'REJECTED'
  | 'WITHDRAWN'
  | 'EXPIRED';

export type QueueRow = {
  applicationId: string;
  candidateId: string;
  jobId: string;
  name: string;
  city: string | null;
  stage: Stage;
  appliedAt: string;
  version: number;
  resumeId: string | null;
  parserStatus: string | null;
  verified: number;
  clarify: number;
  notShown: number;
  /** Other open applications by the same person, in this firm. */
  otherApplications: number;
};

export type ViewId = 'needs-review' | 'screening' | 'shortlisted' | 'interviewing' | 'offer' | 'active' | 'closed';
export type SortId = 'oldest' | 'newest' | 'name';
export type FlagId = 'questions' | 'unreadable' | null;

export const VIEWS: ReadonlyArray<{ id: ViewId; label: string; stages: Stage[]; hint: string }> = [
  { id: 'needs-review', label: 'Needs review', stages: ['APPLIED'], hint: 'Applied and not yet looked at by anyone.' },
  { id: 'screening', label: 'Screening', stages: ['SCREENING'], hint: 'Being screened.' },
  { id: 'shortlisted', label: 'Shortlisted', stages: ['SHORTLISTED'], hint: 'Shortlisted for interview or submittal.' },
  { id: 'interviewing', label: 'Interviewing', stages: ['INTERVIEW_SCHEDULED', 'INTERVIEWED'], hint: 'Interview booked or done.' },
  { id: 'offer', label: 'Offer', stages: ['OFFERED'], hint: 'Offer out.' },
  { id: 'active', label: 'All open', stages: ['APPLIED', 'SCREENING', 'SHORTLISTED', 'INTERVIEW_SCHEDULED', 'INTERVIEWED', 'OFFERED'], hint: 'Every application still in progress.' },
  { id: 'closed', label: 'Closed', stages: ['HIRED', 'REJECTED', 'WITHDRAWN', 'EXPIRED'], hint: 'Hired, rejected, withdrawn or expired. Kept for the record.' },
];

export const SORTS: ReadonlyArray<{ id: SortId; label: string; explain: string }> = [
  { id: 'oldest', label: 'Waiting longest', explain: 'Oldest first, so nobody waits longest by accident.' },
  { id: 'newest', label: 'Newest', explain: 'Newest application first.' },
  { id: 'name', label: 'Name', explain: 'By name, A to Z.' },
];

/** The next stage most reviews move to. Other allowed moves are in the move menu. */
export const NEXT_STAGE: Partial<Record<Stage, Stage>> = {
  APPLIED: 'SCREENING',
  SCREENING: 'SHORTLISTED',
  SHORTLISTED: 'INTERVIEW_SCHEDULED',
  INTERVIEW_SCHEDULED: 'INTERVIEWED',
  INTERVIEWED: 'OFFERED',
  OFFERED: 'HIRED',
};

/** Mirrors ApplicationStatusTransitions in application-service. */
export const ALLOWED: Record<Stage, Stage[]> = {
  APPLIED: ['SCREENING', 'SHORTLISTED', 'REJECTED'],
  SCREENING: ['SHORTLISTED', 'INTERVIEW_SCHEDULED', 'REJECTED'],
  SHORTLISTED: ['INTERVIEW_SCHEDULED', 'OFFERED', 'REJECTED'],
  INTERVIEW_SCHEDULED: ['INTERVIEWED', 'REJECTED'],
  INTERVIEWED: ['INTERVIEW_SCHEDULED', 'SHORTLISTED', 'OFFERED', 'REJECTED'],
  OFFERED: ['HIRED', 'REJECTED'],
  HIRED: [],
  REJECTED: [],
  WITHDRAWN: [],
  EXPIRED: [],
};

export function stageLabel(s: string): string {
  switch (s) {
    case 'INTERVIEW_SCHEDULED':
      return 'Interview booked';
    default:
      return s.charAt(0) + s.slice(1).toLowerCase().replaceAll('_', ' ');
  }
}

export type QueueState = {
  jobId: string | null;
  view: ViewId;
  sort: SortId;
  q: string;
  flag: FlagId;
  /** Selected application. */
  app: string | null;
};

const VIEW_IDS = new Set(VIEWS.map((v) => v.id));
const SORT_IDS = new Set(SORTS.map((s) => s.id));

export function parseState(sp: Record<string, string | string[] | undefined>): QueueState {
  const one = (k: string) => {
    const v = sp[k];
    return Array.isArray(v) ? v[0] : v;
  };
  const view = one('view') as ViewId | undefined;
  const sort = one('sort') as SortId | undefined;
  const flag = one('flag');
  return {
    jobId: one('job') || null,
    view: view && VIEW_IDS.has(view) ? view : 'needs-review',
    sort: sort && SORT_IDS.has(sort) ? sort : 'oldest',
    q: (one('q') ?? '').slice(0, 80),
    flag: flag === 'questions' || flag === 'unreadable' ? flag : null,
    app: one('app') || null,
  };
}

/** Query string for a state; defaults are left out so links stay short. */
export function toQuery(s: QueueState): string {
  const p = new URLSearchParams();
  if (s.jobId) p.set('job', s.jobId);
  if (s.view !== 'needs-review') p.set('view', s.view);
  if (s.sort !== 'oldest') p.set('sort', s.sort);
  if (s.q) p.set('q', s.q);
  if (s.flag) p.set('flag', s.flag);
  if (s.app) p.set('app', s.app);
  const str = p.toString();
  return str ? `?${str}` : '';
}

export function inView(r: QueueRow, view: ViewId): boolean {
  return VIEWS.find((v) => v.id === view)!.stages.includes(r.stage);
}

export function applyState(rows: readonly QueueRow[], s: Pick<QueueState, 'view' | 'sort' | 'q' | 'flag'>): QueueRow[] {
  const q = s.q.trim().toLowerCase();
  const out = rows.filter(
    (r) =>
      inView(r, s.view) &&
      (!q || r.name.toLowerCase().includes(q) || (r.city ?? '').toLowerCase().includes(q)) &&
      (s.flag !== 'questions' || r.clarify > 0) &&
      (s.flag !== 'unreadable' || (r.parserStatus !== null && r.parserStatus !== 'PARSED')),
  );
  const byDate = (a: QueueRow, b: QueueRow) => a.appliedAt.localeCompare(b.appliedAt) || a.applicationId.localeCompare(b.applicationId);
  switch (s.sort) {
    case 'newest':
      return out.sort((a, b) => byDate(b, a));
    case 'name':
      return out.sort((a, b) => a.name.localeCompare(b.name) || byDate(a, b));
    default:
      return out.sort(byDate);
  }
}

export function counts(rows: readonly QueueRow[]): Record<ViewId, number> {
  const c = Object.fromEntries(VIEWS.map((v) => [v.id, 0])) as Record<ViewId, number>;
  for (const r of rows) for (const v of VIEWS) if (v.stages.includes(r.stage)) c[v.id]++;
  return c;
}

/**
 * Next or previous row. When the selected row has left the list (it was moved), the step is taken
 * from where it was, given as `anchorIndex`, so the reviewer does not jump back to the top.
 */
export function step(visible: readonly QueueRow[], selected: string | null, delta: 1 | -1, anchorIndex = 0): string | null {
  if (visible.length === 0) return null;
  const i = selected ? visible.findIndex((r) => r.applicationId === selected) : -1;
  if (i === -1) {
    const at = Math.min(Math.max(anchorIndex + (delta === 1 ? 0 : -1), 0), visible.length - 1);
    return visible[at].applicationId;
  }
  const j = Math.min(Math.max(i + delta, 0), visible.length - 1);
  return visible[j].applicationId;
}

/** Applies a confirmed stage move to the local list, so counts reconcile without a reload. */
export function withStage(rows: readonly QueueRow[], applicationId: string, stage: Stage, version: number): QueueRow[] {
  return rows.map((r) => (r.applicationId === applicationId ? { ...r, stage, version } : r));
}

/** "3d", "5h", "just now": compact, aligned, for list rows. */
export function ago(iso: string, now: number): string {
  const ms = Math.max(0, now - Date.parse(iso));
  const m = Math.floor(ms / 60000);
  if (m < 1) return 'now';
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 60) return `${d}d`;
  return `${Math.floor(d / 30)}mo`;
}

/** True when a key event comes from somewhere a person is typing, so shortcuts must stay quiet. */
export function isTypingTarget(el: { tagName?: string; isContentEditable?: boolean; closest?: (s: string) => unknown } | null): boolean {
  if (!el) return false;
  const tag = (el.tagName ?? '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable) return true;
  return Boolean(el.closest?.('[role=dialog],[role=menu],[role=listbox],[contenteditable=true]'));
}

/**
 * Whether this person may move applications between stages. The server is the real check
 * (hiring managers get 403); this only hides buttons that would fail. No session (local demo)
 * means the demo recruiter.
 */
export function canMoveApplications(roles: readonly string[] | null | undefined): boolean {
  if (!roles) return true;
  return roles.some((r) => ['RECRUITER', 'TENANT_ADMIN', 'SUPER_ADMIN'].includes(r.replace(/^ROLE_/, '')));
}
