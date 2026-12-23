export type JobocateClientOptions = {
  baseUrl: string;
  getAccessToken?: () => string | undefined | Promise<string | undefined>;
  /** When set, sends `X-Jobocate-Tenant-Id` (local dev; production should use JWT-only paths). */
  getTenantId?: () => string | undefined | Promise<string | undefined>;
  /** When set, sends `X-Jobocate-Candidate-Id` (local dev shim until JWT-derived identity lands). */
  getCandidateId?: () => string | undefined | Promise<string | undefined>;
  /** When set, sends `X-Jobocate-User-Id` so the service records who acted (local dev shim). */
  getUserId?: () => string | undefined | Promise<string | undefined>;
  /**
   * Lets small requests finish after the page is left or closed (fetch `keepalive`). Use it only
   * for clients that send small JSON bodies, such as Review queue decisions.
   */
  keepalive?: boolean;
};

export type SearchGatewayClientOptions = {
  baseUrl: string;
  tenantId: string;
};

export type JobSearchRequest = {
  query?: string;
  filters?: Record<string, unknown>;
  limit?: number;
};

export type JobSearchGetParams = {
  q?: string;
  country?: string;
  region?: string;
  city?: string;
  location?: string;
  employment_type?: string;
  remote_policy?: string;
  skills?: string[];
  salary_min_cents?: number;
  salary_max_cents?: number;
  experience_min_years?: number;
  experience_max_years?: number;
  page?: number;
  size?: number;
  sort?: 'relevance' | 'recency' | 'salary_asc' | 'salary_desc';
};

export type FacetBucket = { value: string; count: number };

export type JobSearchHit = {
  id: string;
  score: number;
  highlight?: Record<string, string[]>;
  document: Record<string, unknown>;
};

export type JobSearchResponse = {
  total: { value: number; relation: string };
  hits: JobSearchHit[];
  facets: Record<string, FacetBucket[]>;
  page?: number;
  size?: number;
};

export type AutocompleteSuggestion = {
  job_id?: string;
  title?: string;
  company_name?: string;
};

export type CandidateProfile = {
  id: string;
  email: string;
  fullName: string;
  headline?: string | null;
  summary?: string | null;
  locationCity?: string | null;
  locationRegion?: string | null;
  locationCountry?: string | null;
  visibility: 'PRIVATE' | 'TENANT_ONLY' | 'PUBLIC_TO_RECRUITERS';
  availability?: 'ACTIVE_LOOKING' | 'OPEN_TO_OPPORTUNITIES' | 'NOT_LOOKING' | null;
  desiredRoles?: string[];
  skills?: string[];
  salaryExpectationMinCents?: number | null;
  salaryExpectationMaxCents?: number | null;
  currencyCode?: string | null;
  consentSearchable: boolean;
  consentResumeShared: boolean;
  links?: Record<string, string>;
  updatedAt?: string;
};

/** Row returned by the tenant-scoped `GET /api/v1/candidates` list. */
/** Recruiter-side candidate detail, as candidate-service returns it. */
export type CandidateDetail = {
  id: string;
  email: string;
  fullName: string;
  headline?: string | null;
  summary?: string | null;
  locationCity?: string | null;
  locationRegion?: string | null;
  locationCountry?: string | null;
  availability?: string | null;
  visibility?: string | null;
  consentSearchable: boolean;
};

export type CandidateSummary = {
  id: string;
  email: string;
  fullName: string;
  headline?: string | null;
};

/** Someone who works at your firm. Never includes candidates. */
export type Colleague = {
  id: string;
  displayName?: string | null;
  email: string;
  roles: string[];
  lastLoginAt?: string | null;
};

/** A job's must-haves for searching your own database. */
export type TalentQuery = {
  titles: string[];
  /** Every group is one must-have; any term in a group counts. */
  skills: string[][];
  exclude?: string[];
  /** City, province or country. Together they count as one must-have. */
  places?: string[];
  minYears?: number;
  limit?: number;
};

/** One of your own candidates, ranked by must-haves found. */
export type TalentMatch = {
  id: string;
  fullName: string;
  headline?: string | null;
  locationCity?: string | null;
  locationRegion?: string | null;
  availability?: string | null;
  found: number;
  of: number;
  /** The spelling found for each must-have found. */
  matched: string[];
  /** Must-haves not mentioned, which is not the same as not having them. */
  missing: string[];
  updatedAt: string;
};

export type CandidateProfileInput = Partial<
  Pick<
    CandidateProfile,
    | 'fullName'
    | 'headline'
    | 'summary'
    | 'locationCity'
    | 'locationRegion'
    | 'locationCountry'
    | 'visibility'
    | 'availability'
    | 'desiredRoles'
    | 'skills'
    | 'salaryExpectationMinCents'
    | 'salaryExpectationMaxCents'
    | 'currencyCode'
    | 'consentSearchable'
    | 'consentResumeShared'
    | 'links'
  >
>;

export type ResumeParserStatus = 'PENDING' | 'IN_PROGRESS' | 'PARSED' | 'FAILED';

export type Resume = {
  id: string;
  candidateProfileId?: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  /** Backend `IN_PROGRESS` is exposed as-is; older `COMPLETED` aliases to `PARSED`. */
  parserStatus: ResumeParserStatus;
  uploadedAt: string;
  parsedAt?: string | null;
  parserError?: string | null;
  isPrimary?: boolean;
  isDefault?: boolean;
  versionLabel?: string | null;
};

export type ResumeUploadUrl = {
  resumeId: string;
  uploadUrl: string;
  s3Key: string;
  expiresAt: string;
};

export type ResumeParsedFields = {
  resumeId: string;
  fullName?: string | null;
  email?: string | null;
  phone?: string | null;
  locationCity?: string | null;
  locationRegion?: string | null;
  locationCountry?: string | null;
  skills?: string[];
  totalExperienceYears?: number | null;
  parserVersion?: string | null;
  parsedAt?: string | null;
  reviewStatus: 'PENDING' | 'PROPOSED' | 'APPLIED' | 'REJECTED';
};

export type ClientStatus = 'ACTIVE' | 'DORMANT' | 'PROSPECT';

/** A client company (job-service). Jobs point to it through organizationId. */
export type ClientRecord = {
  id: string;
  name: string;
  status: ClientStatus;
  channel: string;
  ownerUserId?: string | null;
  lastContactAt?: string | null;
  msaEndsOn?: string | null;
  /** Published jobs whose organizationId is this client. */
  openJobs: number;
  createdAt: string;
  /** IATS-271: how this client sees people on shortlist links made from now on. */
  candidateNameDisplay?: CandidateNameDisplay;
};

export type CandidateNameDisplay = 'FULL' | 'INITIALS';

export type ClientInput = {
  name?: string;
  status?: ClientStatus;
  channel?: string;
  ownerUserId?: string;
  lastContactAt?: string;
  /** ISO date, e.g. 2027-03-31. */
  msaEndsOn?: string;
  candidateNameDisplay?: CandidateNameDisplay;
};

export type ContactRole = 'HIRING_MANAGER' | 'PROCUREMENT' | 'HR' | 'EXECUTIVE' | 'MSP' | 'OTHER';

/** A job order a client contact gave (job-service, IATS-259). */
export type ContactRequisition = {
  jobId: string;
  title: string;
  status: string;
  receivedAt: string;
};

/** A person at a client. The one who gave a job order is its PIC (person in charge). */
export type ClientContact = {
  id: string;
  clientId: string;
  fullName: string;
  title?: string | null;
  email?: string | null;
  phone?: string | null;
  role: ContactRole;
  primary: boolean;
  active: boolean;
  lastContactAt?: string | null;
  notes?: string | null;
  requisitions: ContactRequisition[];
};

export type ClientContactInput = {
  fullName?: string;
  title?: string;
  email?: string;
  phone?: string;
  role?: ContactRole;
  primary?: boolean;
  active?: boolean;
  lastContactAt?: string;
  notes?: string;
};

/** Who gave a job order. contact is null until someone records it. */
export type RequestedBy = {
  jobId: string;
  contact: ClientContact | null;
  receivedAt: string | null;
};

export type SubmittalStatus =
  | 'AWAITING_APPROVAL'
  | 'CLIENT_REVIEWING'
  | 'INTERVIEW'
  | 'OFFER'
  | 'CLIENT_PASSED'
  | 'WITHDRAWN';

export type NextStepSubject = 'CANDIDATE' | 'CLIENT';

/** What someone at the firm promised to do next, and by when (IATS-267). `dueOn` is YYYY-MM-DD. */
export type NextStep = {
  id: string;
  subjectType: NextStepSubject;
  subjectId: string;
  body: string;
  dueOn: string;
  ownerUserId: string;
  createdAt: string;
  doneAt?: string | null;
  doneBy?: string | null;
};

/** Why a client passed. NOT_SAID: they gave nothing to act on. */
export type PassReason = 'SKILLS' | 'PAY' | 'LOCATION' | 'TIMING' | 'FIT' | 'NOT_SAID';

/** A candidate put forward to a client (application-service). Approving records a person sent it. */
export type SubmittalRecord = {
  id: string;
  applicationId: string;
  jobId: string;
  candidateProfileId: string;
  clientId?: string | null;
  channel: string;
  status: SubmittalStatus;
  /** Dollars per hour. */
  billRate?: number | null;
  /** Dollars per hour offered to the candidate (IATS-237). */
  payRate?: number | null;
  /** Gross margin as a share of bill, when both rates are set. */
  margin?: number | null;
  /** Under the firm's margin floor: flagged for the approver, never blocked. */
  belowMarginFloor?: boolean;
  ownerUserId?: string | null;
  approvedByUserId?: string | null;
  submittedAt?: string | null;
  lastClientActivityAt?: string | null;
  latestNote?: string | null;
  /** Null unless the client passed, and on passes recorded before reasons were asked for. */
  passReason?: PassReason | null;
  createdAt: string;
  /** IATS-271: the times the client offered with an interview answer on their shortlist link. */
  clientAvailability?: string | null;
  /**
   * IATS-273: an unresolved reply or logged call is newer than the last thing sent, or a decision
   * was recorded since. Never suggest a chase or pause while this is true.
   */
  replyWaiting?: boolean;
  /** IATS-273: delivery of the latest email sent from Insyght for this submittal, if any. */
  mailDelivery?: MailDeliveryStatus | null;
  /** The latest email failed or bounced: nothing reached the client, so nothing is chased. */
  sendFailed?: boolean;
};

/** IATS-273: where an email sent from Insyght stands with the relay and the client's server. */
export type MailDeliveryStatus = 'SENDING' | 'SENT' | 'FAILED' | 'BOUNCED';

/** IATS-273: the agency's own sending domain. Mail goes out from reply.<domain>. */
export type MailDomainStatus = 'PENDING' | 'VERIFIED' | 'FAILED';
export type MailDnsRecord = {
  purpose: 'MX' | 'SPF' | 'DKIM' | 'DMARC';
  type: 'MX' | 'TXT';
  name: string;
  value: string;
  /** Null until a check has run. */
  ok: boolean | null;
};
export type MailDomain = {
  id: string;
  domain: string;
  replySubdomain: string;
  status: MailDomainStatus;
  verifiedAt: string | null;
  lastCheckedAt: string | null;
  records: MailDnsRecord[];
  /** True only once VERIFIED. */
  sendingEnabled: boolean;
};
/** The recruiter's own address on the reply subdomain, and where their no-reply copies go. */
export type MailSender = {
  localPart: string;
  displayName: string;
  copyTo: string;
  timeZone: string;
  address: string | null;
};
export type MailSenderInput = Omit<MailSender, 'address'>;
export type SubmittalMailRequest = {
  toEmail: string;
  toName: string;
  subject: string;
  body: string;
  attachCv: boolean;
};
export type SubmittalMailPreview = {
  from: string;
  to: string;
  replyTo: string;
  subject: string;
  body: string;
  attachment: { filename: string; sizeBytes: number } | null;
  copyTo: string;
  /**
   * Binds the send to exactly this preview (tenant, person, submittal, every field and the CV).
   * Expires after 15 minutes; a changed email gets 409 MAIL_PREVIEW_MISMATCH.
   */
  approvalToken: string;
};
/**
 * IATS-273: mail that may still name an erased person, where the match was not sure enough to
 * delete on its own. Firm administrators only.
 */
export type ErasureReviewItem = {
  id: string;
  route: InboundRoute;
  fromAddress: string | null;
  subject: string | null;
  bodyText: string | null;
  receivedAt: string;
  reason: 'name_only' | 'weak_name' | 'excluded_address' | 'bulk_delete';
};

/** Replies and calls waiting on the firm, and the submittals they hold (no chase for those). */
export type MailWaiting = {
  repliesWaiting: number;
  submittalIds: string[];
  /** Submittals whose latest email failed or bounced. */
  failedSends?: number;
};
/** `delivery` is QUEUED: the relay has not taken it yet; see the thread for SENT or FAILED. */
export type SubmittalMailSent = {
  threadId: string;
  messageId: string;
  sentAt: string;
  delivery?: 'QUEUED';
};
export type MailMessage = {
  id: string;
  direction: 'OUTBOUND' | 'INBOUND';
  /** Outbound only. */
  deliveryStatus?: MailDeliveryStatus | null;
  fromAddress: string;
  subject: string | null;
  bodyText: string | null;
  at: string;
};
export type MailThread = {
  id: string;
  submittalId: string;
  clientEmail: string;
  clientName: string | null;
  subject: string;
  replyAddress: string;
  createdAt: string;
  lastOutboundAt: string | null;
  messages: MailMessage[];
};
/** OFFER comes only from a recorded client update or a sync, never from a reply proposal. */
export type MailDecisionKind = 'INTERVIEW' | 'PASS' | 'QUESTION' | 'OFFER';
export type InboundRoute = 'THREAD' | 'SENDER' | 'FORWARDING' | 'REVIEW' | 'CALL';
/** A reply that reached Insyght, or a logged call. The proposal is the AI's guess; a person confirms. */
export type InboundMail = {
  id: string;
  threadId: string | null;
  submittalId: string | null;
  route: InboundRoute;
  fromAddress: string;
  fromName: string | null;
  subject: string | null;
  bodyText: string | null;
  receivedAt: string;
  autoSubmitted: boolean;
  bounce: boolean;
  /** `aligned`: an SPF or DKIM pass is aligned with the From domain (server-computed). */
  auth: { spf: string; dkim: string; dmarc: string; aligned?: boolean } | null;
  /** Server-computed: the sender failed checks, or could not be verified. Never one-click then. */
  authWarning?: null | 'failed' | 'unverified' | 'different_sender';
  proposal: {
    decision: MailDecisionKind | 'OTHER';
    passReason: PassReason | null;
    confidence: number;
    span: string | null;
  } | null;
  /** FAILED: no proposal could be made, or it timed out. A person reviews it. */
  proposalStatus: 'PENDING' | 'READY' | 'NONE' | 'FAILED';
  oneClick: boolean;
  resolution: null | 'CONFIRMED' | 'DISMISSED' | 'NOT_A_DECISION';
  resolvedAt: string | null;
};
export type DecisionChannel =
  | 'thread_reply'
  | 'from_reply'
  | 'forwarded'
  | 'phone'
  | 'link'
  | 'other';
export type SubmittalDecision = {
  id: string;
  submittalId: string;
  decision: MailDecisionKind;
  passReason: PassReason | null;
  channel: DecisionChannel;
  receivedAt: string;
  capturedAt: string;
  wrongMatch: boolean;
  mailMessageId: string | null;
};
export type LogDecisionInput = {
  decision: MailDecisionKind;
  passReason?: PassReason;
  note?: string;
  channel: 'phone' | 'other';
  receivedAt?: string;
};
export type ConfirmInboundInput = {
  submittalId?: string;
  decision: MailDecisionKind;
  passReason?: PassReason;
  note?: string;
  /**
   * True when a person reviewed the reply in the full form. Required by the server unless the
   * reply is one-click (409 MAIL_REVIEW_REQUIRED).
   */
  reviewed: boolean;
  /** The person ticked that they checked a sender warning. Required with a warning. */
  warningAcknowledged: boolean;
};

/** A client shortlist link, recruiter side (IATS-239, IATS-271). The token is never listed. */
export type ShortlistLink = {
  id: string;
  jobId: string;
  clientId: string;
  contactName: string;
  createdAt: string;
  expiresAt: string;
  open: boolean;
  firstViewedAt: string | null;
  lastResponseAt: string | null;
  people: number;
  waiting: number;
  /** Past the reply-by date with people still waiting. */
  quiet: boolean;
  replyBy: string;
  /** IANA zone the recruiter chose the date in; null on links made before it was kept. */
  replyByZone?: string | null;
  lastRemindedAt: string | null;
  nameDisplay: CandidateNameDisplay;
  /** As the client sees them, initials included, for a reminder written to the client. */
  waitingNames: string[];
  waitingSubmittalIds: string[];
  /**
   * IATS-273: a submittal on the link has a waiting reply, call or recorded decision since the
   * last send. No reminder or chase while true; `quiet` is then false.
   */
  replyWaiting?: boolean;
};

export type CreateShortlistInput = {
  jobId: string;
  clientId: string;
  contactName: string;
  items: { submittalId: string; displayName: string; summary?: string }[];
  /** Days the link stays open, 1 to 30. Default 14. */
  days?: number;
  /** ISO instant; default the end of the second weekday from now. Must be before the link closes. */
  replyBy?: string;
  /** IANA time zone the date was chosen in, e.g. America/Toronto, for showing it to the client. */
  replyByZone?: string;
  /** Can only make names stricter than the client's own setting. */
  nameDisplay?: CandidateNameDisplay;
};

/** The earliest open reply-by for a submittal still waiting on the client (IATS-271). */
export type ShortlistReplyBy = { submittalId: string; replyBy: string; replyByZone: string | null };

/** Returned once: only a hash of the token is kept. */
export type ShortlistCreated = { id: string; token: string; expiresAt: string; replyBy: string };

/** How quickly a client answers its shortlist links, over `windowDays` (IATS-271). */
export type ClientResponsiveness = {
  windowDays: number;
  links: number;
  answered: number;
  medianHoursToFirstAnswer: number | null;
  answeredLate: number;
  unansweredLate: number;
};

export type CreateSubmittalInput = {
  applicationId: string;
  clientId?: string;
  channel?: string;
  billRate?: number;
  payRate?: number;
  ownerUserId?: string;
  /**
   * The same person went to the same client in the last 180 days. Without this the service answers
   * 409 SUBMITTAL_ALREADY_WITH_CLIENT; a person sets it after checking with the client.
   */
  confirmResubmit?: boolean;
};

export type PlacementExtension = 'NONE' | 'ASKED' | 'AGREED' | 'DECLINED';

/** A person hired a candidate for a client (application-service). Dates are YYYY-MM-DD. */
/** One entry in the recruiter activity log, assembled from existing records. Newest first. */
export type ActivityRecord = {
  id: string;
  at: string;
  actorKind: 'PERSON' | 'AGENT' | 'SYSTEM';
  actorUserId?: string | null;
  /** A timeline entry type such as STATUS_CHANGE, or DRAFT_READY, DRAFT_FAILED, DRAFT_APPROVED,
   * DRAFT_REJECTED or SUBMITTAL_APPROVED. */
  code: string;
  fromValue?: string | null;
  toValue?: string | null;
  /** The AI artifact kind, submittal channel, or timeline summary. */
  detail?: string | null;
  reason?: string | null;
  applicationId?: string | null;
  candidateProfileId?: string | null;
  jobId?: string | null;
};

/** Desk report over the last `days` days. Counts only; no money is tracked yet. */
export type DeskReport = {
  days: number;
  since: string;
  funnel: { stage: string; count: number }[];
  /** By application source: DIRECT, JOB_BOARD, IMPORT or REFERRAL. */
  sources: { source: string; applications: number; submitted: number; started: number }[];
  /** By AI artifact kind: drafts put up for review and how people decided. */
  agents: { kind: string; proposals: number; approved: number; rejected: number }[];
};

/** Per-desk counts from application-service. Queue is what waits now, the rest is the window. */
export type DeskMetrics = {
  days: number;
  since: string;
  desks: {
    userId: string;
    submittals: number;
    interviews: number;
    starts: number;
    queue: number;
  }[];
  /** The same candidate put forward to the same client by more than one desk, still open. */
  duplicates: { candidateProfileId: string; clientId: string; ownerUserIds: string[] }[];
};

/** Per-desk counts from job-service: published roles now, clients added in the window. */
export type DeskRoles = {
  days: number;
  since: string;
  desks: { userId: string; roles: number; newClients: number }[];
};

/** IATS-247: a VMS requisition the firm supplies. */
export type VmsSystem = 'BEELINE' | 'FIELDGLASS' | 'VECTORVMS';

export type VmsOrder = {
  id: string;
  vms: VmsSystem;
  program: string;
  externalId: string;
  jobId?: string | null;
  title: string;
  billRateMax?: number | null;
  positions?: number | null;
  submittalLimit?: number | null;
  dueAt?: string | null;
  status: 'OPEN' | 'CLOSED';
  submitted: number;
  slotsLeft?: number | null;
  dueSoon: boolean;
  pastDue: boolean;
  updatedAt: string;
};

/** The signed-in recruiter's Microsoft 365 connection (IATS-249). */
export type M365Status = {
  available: boolean;
  connected: boolean;
  mailbox?: string | null;
  connectedAt?: string | null;
};
export type M365Busy = { email: string; start: string; end: string; status: string };

export type UpsertVmsOrderInput = {
  vms: VmsSystem;
  program: string;
  externalId: string;
  jobId?: string;
  title: string;
  billRateMax?: number;
  positions?: number;
  submittalLimit?: number;
  dueAt?: string;
};

export type PlacementRecord = {
  id: string;
  applicationId: string;
  jobId: string;
  candidateProfileId: string;
  clientId?: string | null;
  startDate: string;
  endDate: string;
  /** Dollars per hour. */
  billRate: number;
  payRate: number;
  extension: PlacementExtension;
  ownerUserId?: string | null;
  createdAt: string;
};

export type CreatePlacementInput = {
  applicationId: string;
  clientId?: string;
  startDate: string;
  endDate: string;
  billRate: number;
  payRate: number;
  ownerUserId?: string;
};

export type InterviewType = 'PHONE' | 'VIDEO' | 'ONSITE' | 'TECHNICAL' | 'PANEL';
export type InterviewStatus = 'SCHEDULED' | 'RESCHEDULED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW';

export type InterviewRecord = {
  id: string;
  applicationId: string;
  jobId: string;
  type: InterviewType;
  status: InterviewStatus;
  scheduledStart: string;
  scheduledEnd: string;
  location?: string | null;
  meetingUrl?: string | null;
  cancellationReason?: string | null;
  kitId?: string | null;
  createdAt?: string | null;
};

/** One focus area of an interview kit: what to assess, questions, and a 1 to 4 rubric. */
export type InterviewFocusArea = {
  key: string;
  name: string;
  description?: string | null;
  questions: string[];
  rubric: { '1': string; '2': string; '3': string; '4': string };
};

/** One interview round. jobId null means a library kit. */
export type InterviewKit = {
  id: string;
  jobId?: string | null;
  name: string;
  position: number;
  interviewType: InterviewType;
  durationMinutes: number;
  focusAreas: InterviewFocusArea[];
  updatedAt?: string | null;
};

export type InterviewKitInput = {
  jobId?: string | null;
  name: string;
  position?: number;
  interviewType: InterviewType;
  durationMinutes?: number;
  focusAreas: InterviewFocusArea[];
};

export type InterviewRecommendation = 'STRONG_HIRE' | 'HIRE' | 'NO_HIRE' | 'STRONG_NO_HIRE';

export type InterviewFeedback = {
  id: string;
  interviewId: string;
  applicationId: string;
  /** Null for a client interviewer's scorecard (see guestLinkId). */
  interviewerUserId?: string | null;
  guestLinkId?: string | null;
  kitId?: string | null;
  overallScore?: number | null;
  recommendation?: InterviewRecommendation | null;
  /** With a kit: area = focus area key, score 1 to 4 or null (not assessed). */
  scores: { area: string; score: number | null; note?: string | null }[];
  summary?: string | null;
  submittedAt: string;
};

export type InterviewPanelStatus = {
  interviewId: string;
  interviewers: { userId: string; submitted: boolean }[];
  /** True when the caller is on the panel and has not submitted yet. */
  hiddenUntilYouSubmit: boolean;
};

export type InterviewDebriefRound = {
  interviewId: string;
  kitId?: string | null;
  kitName?: string | null;
  scheduledStart: string;
  status: InterviewStatus;
  interviewers: { userId: string; submitted: boolean }[];
  guests: { guestLinkId: string; name: string; organization?: string | null; submitted: boolean }[];
  hiddenUntilYouSubmit: boolean;
  areas: {
    key: string;
    name: string;
    scores: {
      interviewerUserId?: string | null;
      guestLinkId?: string | null;
      score: number | null;
      note?: string | null;
    }[];
  }[];
  scorecards: InterviewFeedback[];
};

/** A client interviewer invited to one interview. */
export type InterviewGuest = {
  id: string;
  interviewId: string;
  name: string;
  organization?: string | null;
  expiresAt: string;
  revokedAt?: string | null;
  submitted: boolean;
};

export type InterviewBookingStatus = 'OPEN' | 'BOOKED' | 'DECLINED' | 'WITHDRAWN';

/** A private link where a candidate books one of the offered times. */
export type InterviewBookingLink = {
  id: string;
  applicationId: string;
  jobId: string;
  kitId?: string | null;
  type: InterviewType;
  durationMinutes: number;
  location?: string | null;
  status: InterviewBookingStatus;
  expiresAt: string;
  openSlots: string[];
  interviewId?: string | null;
  bookedStart?: string | null;
  candidateTimeZone?: string | null;
  createdAt?: string | null;
};

export type ApplicationSummary = {
  id: string;
  jobId: string;
  jobTitle?: string;
  companyName?: string;
  status: string;
  appliedAt: string;
  updatedAt?: string;
};

export type SavedJob = {
  id: string;
  jobId: string;
  jobTitle?: string;
  companyName?: string;
  savedAt: string;
};

export type Job = {
  id: string;
  tenantId: string;
  slug?: string | null;
  title: string;
  department?: string | null;
  description?: string | null;
  responsibilities?: string | null;
  qualifications?: string | null;
  status: 'DRAFT' | 'PUBLISHED' | 'CLOSED' | 'ARCHIVED';
  employmentType?: string | null;
  remotePolicy?: string | null;
  experienceMinYears?: number | null;
  experienceMaxYears?: number | null;
  salaryMinCents?: number | null;
  salaryMaxCents?: number | null;
  currencyCode?: string | null;
  location?: string | null;
  locationCity?: string | null;
  locationRegion?: string | null;
  locationCountry?: string | null;
  publishedAt?: string | null;
  closedAt?: string | null;
  pipelineId?: string | null;
  organizationId?: string | null;
  skills?: string[];
};

export type CreateJobInput = {
  title: string;
  department?: string;
  description?: string;
  responsibilities?: string;
  qualifications?: string;
  employmentType?: string;
  remotePolicy?: string;
  experienceMinYears?: number;
  experienceMaxYears?: number;
  salaryMinCents?: number;
  salaryMaxCents?: number;
  currencyCode?: string;
  location?: string;
  locationCity?: string;
  locationRegion?: string;
  locationCountry?: string;
  organizationId?: string;
  pipelineId?: string;
  skills?: string[];
};

export type ApplicationDetail = ApplicationSummary & {
  candidateProfileId: string;
  resumeIdUsed?: string | null;
  coverLetterText?: string | null;
  rejectionReason?: string | null;
  withdrawalReason?: string | null;
  source?: string | null;
};

export type AiArtifactKind =
  | 'RESUME_VARIANT'
  | 'COVER_LETTER'
  | 'CANDIDATE_SUMMARY'
  | 'MATCH_EXPLANATION'
  | 'INTERVIEW_QA'
  | 'REJECTION_EMAIL'
  | 'SCREENING_QUESTIONS'
  | 'SHORTLIST_RECOMMENDATION'
  | 'CANDIDATE_UPDATE'
  | 'CALL_NOTE';

export type AiArtifactStatus =
  | 'DRAFT'
  | 'READY_FOR_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'FAILED'
  | 'ARCHIVED';

export type AiArtifactSubjectType =
  | 'CANDIDATE_PROFILE'
  | 'APPLICATION'
  | 'JOB'
  | 'RESUME'
  | 'INTERVIEW';

export type AiArtifact = {
  id: string;
  tenantId?: string;
  kind: AiArtifactKind;
  subjectEntityType: AiArtifactSubjectType;
  subjectEntityId: string;
  relatedApplicationId?: string | null;
  relatedJobId?: string | null;
  relatedResumeId?: string | null;
  promptVersion: string;
  modelVersion: string;
  status: AiArtifactStatus;
  reviewRequired: boolean;
  requestedByUserId?: string | null;
  approvedByUserId?: string | null;
  rejectedByUserId?: string | null;
  rejectionReason?: string | null;
  failureReason?: string | null;
  outputText?: string | null;
  outputS3Key?: string | null;
  createdAt: string;
  readyAt?: string | null;
  approvedAt?: string | null;
  rejectedAt?: string | null;
};

export type RequestAiArtifactInput = {
  kind: AiArtifactKind;
  subjectEntityType: AiArtifactSubjectType;
  subjectEntityId: string;
  relatedApplicationId?: string;
  relatedJobId?: string;
  relatedResumeId?: string;
  promptVersion?: string;
  modelVersion?: string;
  reviewRequired?: boolean;
  inputs?: Record<string, unknown>;
  idempotencyKey?: string;
};

export type TimelineEntry = {
  id: string;
  applicationId: string;
  entryType: string;
  fromValue?: string | null;
  toValue?: string | null;
  summary?: string | null;
  actorUserId?: string | null;
  actorRole?: string | null;
  createdAt: string;
};

export class JobocateHttpError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly body: string,
  ) {
    super(message);
    this.name = 'JobocateHttpError';
  }
}

export function createJobocateClient(options: JobocateClientOptions) {
  const baseUrl = options.baseUrl.replace(/\/$/, '');

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const headers = new Headers(init?.headers);
    if (!headers.has('Content-Type') && init?.body) {
      headers.set('Content-Type', 'application/json');
    }
    const token = await options.getAccessToken?.();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    const tenantId = await options.getTenantId?.();
    if (tenantId) {
      headers.set('X-Jobocate-Tenant-Id', tenantId);
    }
    const candidateId = await options.getCandidateId?.();
    if (candidateId) {
      headers.set('X-Jobocate-Candidate-Id', candidateId);
    }
    const userId = await options.getUserId?.();
    if (userId) {
      headers.set('X-Jobocate-User-Id', userId);
    }

    const res = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers,
      ...(options.keepalive ? { keepalive: true } : {}),
    });
    const text = await res.text();
    if (!res.ok) {
      throw new JobocateHttpError(`HTTP ${res.status}`, res.status, text);
    }
    return text ? (JSON.parse(text) as T) : (null as T);
  }

  return {
    jobs: {
      listOpen: () => request<Job[]>(`/api/v1/jobs?status=PUBLISHED`),
      get: (id: string) => request<Job>(`/api/v1/jobs/${encodeURIComponent(id)}`),
      /** Newest first, at most 100 a call. Every word of `q` must be in the title, team, place or client. */
      listForRecruiter: (params?: {
        status?: Job['status'];
        q?: string;
        ids?: readonly string[];
        limit?: number;
        offset?: number;
      }) => {
        const qs = new URLSearchParams();
        if (params?.q) qs.set('q', params.q);
        if (params?.ids?.length) qs.set('ids', params.ids.join(','));
        if (params?.status) qs.set('status', params.status);
        if (params?.limit != null) qs.set('limit', String(params.limit));
        if (params?.offset != null) qs.set('offset', String(params.offset));
        const suffix = qs.toString() ? `?${qs.toString()}` : '';
        return request<Job[]>(`/api/v1/jobs${suffix}`);
      },
      create: (input: CreateJobInput) =>
        request<Job>(`/api/v1/jobs`, {
          method: 'POST',
          body: JSON.stringify(input),
        }),
      update: (id: string, input: Partial<CreateJobInput>) =>
        request<Job>(`/api/v1/jobs/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify(input),
        }),
      publish: (id: string) =>
        request<Job>(`/api/v1/jobs/${encodeURIComponent(id)}/publish`, { method: 'POST' }),
      unpublish: (id: string) =>
        request<Job>(`/api/v1/jobs/${encodeURIComponent(id)}/unpublish`, { method: 'POST' }),
      close: (id: string) =>
        request<Job>(`/api/v1/jobs/${encodeURIComponent(id)}/close`, { method: 'POST' }),
      clone: (id: string) =>
        request<Job>(`/api/v1/jobs/${encodeURIComponent(id)}/clone`, { method: 'POST' }),
    },
    tenants: {
      me: () => request<unknown>(`/api/v1/tenants/me`),
    },
    recruiterApplications: {
      /** Newest first. `limit` is capped at 500 by the service. */
      listForJob: (jobId: string, opts: { status?: string; limit?: number } = {}) => {
        const q = new URLSearchParams();
        if (opts.status) q.set('status', opts.status);
        if (opts.limit) q.set('limit', String(opts.limit));
        const qs = q.toString();
        return request<ApplicationDetail[]>(
          `/api/v1/jobs/${encodeURIComponent(jobId)}/applications${qs ? `?${qs}` : ''}`,
        );
      },
      get: (id: string) =>
        request<ApplicationDetail>(`/api/v1/applications/${encodeURIComponent(id)}`),
      transition: (id: string, body: { to: string; rejectionReason?: string }) =>
        request<ApplicationDetail>(`/api/v1/applications/${encodeURIComponent(id)}/status`, {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      timeline: (id: string) =>
        request<TimelineEntry[]>(`/api/v1/applications/${encodeURIComponent(id)}/timeline`),
    },
    recruiterCandidates: {
      /** The newest people, at most 200: a firm can hold a million. `q` finds by name, email, headline or city. */
      list: (params?: { q?: string; ids?: readonly string[]; limit?: number }) => {
        const qs = new URLSearchParams();
        if (params?.q) qs.set('q', params.q);
        if (params?.ids) qs.set('ids', params.ids.join(','));
        if (params?.limit != null) qs.set('limit', String(params.limit));
        const s = qs.toString();
        return request<CandidateSummary[]>(`/api/v1/candidates${s ? `?${s}` : ''}`);
      },
      /** Everyone the firm holds. Can be a few minutes old for a very large firm. */
      count: () => request<{ people: number; unreadable: number }>(`/api/v1/candidates/count`),
      get: (id: string) => request<CandidateDetail>(`/api/v1/candidates/${encodeURIComponent(id)}`),
      /** Ranks your own candidates; contacts nobody. */
      search: (query: TalentQuery) =>
        request<TalentMatch[]>(`/api/v1/candidates/search`, {
          method: 'POST',
          body: JSON.stringify(query),
        }),
      resumes: (id: string) =>
        request<Resume[]>(`/api/v1/candidates/${encodeURIComponent(id)}/resumes`),
    },
    candidate: {
      me: () => request<CandidateProfile>(`/api/v1/candidates/me`),
      updateMe: (input: CandidateProfileInput) =>
        request<CandidateProfile>(`/api/v1/candidates/me`, {
          method: 'PATCH',
          body: JSON.stringify(input),
        }),
    },
    resumes: {
      mine: () => request<Resume[]>(`/api/v1/me/resumes`),
      get: (resumeId: string) =>
        request<Resume>(`/api/v1/me/resumes/${encodeURIComponent(resumeId)}`),
      requestUploadUrl: (input: { filename: string; mimeType: string; sizeBytes: number }) =>
        request<ResumeUploadUrl>(`/api/v1/me/resumes/upload-url`, {
          method: 'POST',
          body: JSON.stringify({
            filename: input.filename,
            mimeType: input.mimeType,
            sizeBytes: input.sizeBytes,
          }),
        }),
      finalize: (resumeId: string, body?: { versionLabel?: string; setDefault?: boolean }) =>
        request<Resume>(`/api/v1/me/resumes/${encodeURIComponent(resumeId)}/finalize`, {
          method: 'POST',
          body: JSON.stringify(body ?? {}),
        }),
      parsedFields: (resumeId: string) =>
        request<ResumeParsedFields>(
          `/api/v1/me/resumes/${encodeURIComponent(resumeId)}/parsed-fields`,
        ),
      applyParsedFields: (resumeId: string) =>
        request<{ candidateProfileId: string; appliedAt: string }>(
          `/api/v1/me/resumes/${encodeURIComponent(resumeId)}/parsed-fields/apply`,
          { method: 'POST' },
        ),
      rejectParsedFields: (resumeId: string) =>
        request<void>(`/api/v1/me/resumes/${encodeURIComponent(resumeId)}/parsed-fields/reject`, {
          method: 'POST',
        }),
      downloadUrl: (resumeId: string) =>
        request<{ url: string; expiresAt: string }>(
          `/api/v1/me/resumes/${encodeURIComponent(resumeId)}/download-url`,
        ),
      delete: (resumeId: string) =>
        request<void>(`/api/v1/me/resumes/${encodeURIComponent(resumeId)}`, {
          method: 'DELETE',
        }),
    },
    applications: {
      mine: () => request<ApplicationSummary[]>(`/api/v1/candidates/me/applications`),
      submit: (input: {
        jobId: string;
        resumeId?: string;
        coverLetterText?: string;
        idempotencyKey?: string;
      }) =>
        request<ApplicationSummary>(`/api/v1/applications`, {
          method: 'POST',
          headers: input.idempotencyKey ? { 'Idempotency-Key': input.idempotencyKey } : undefined,
          body: JSON.stringify({
            jobId: input.jobId,
            resumeIdUsed: input.resumeId,
            coverLetterText: input.coverLetterText,
          }),
        }),
      withdraw: (applicationId: string, reason?: string) =>
        request<ApplicationSummary>(
          `/api/v1/applications/${encodeURIComponent(applicationId)}/withdraw`,
          {
            method: 'POST',
            body: JSON.stringify({ reason }),
          },
        ),
    },
    aiArtifacts: {
      request: (input: RequestAiArtifactInput) => {
        const { idempotencyKey, ...body } = input;
        return request<AiArtifact>(`/api/v1/ai-artifacts`, {
          method: 'POST',
          headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
          body: JSON.stringify(body),
        });
      },
      get: (id: string) => request<AiArtifact>(`/api/v1/ai-artifacts/${encodeURIComponent(id)}`),
      listForSubject: (subjectType: AiArtifactSubjectType, subjectId: string, limit = 50) => {
        const qs = new URLSearchParams({
          subject_type: subjectType,
          subject_id: subjectId,
          limit: String(limit),
        });
        return request<AiArtifact[]>(`/api/v1/ai-artifacts?${qs.toString()}`);
      },
      listMine: (userId: string, limit = 50) => {
        const qs = new URLSearchParams({
          mine_for_user: userId,
          limit: String(limit),
        });
        return request<AiArtifact[]>(`/api/v1/ai-artifacts?${qs.toString()}`);
      },
      /** Drafts waiting for a person to review, oldest first. Recruiter roles only. */
      reviewQueue: (limit = 50) =>
        request<AiArtifact[]>(
          `/api/v1/ai-artifacts/review-queue?limit=${encodeURIComponent(limit)}`,
        ),
      approve: (id: string) =>
        request<AiArtifact>(`/api/v1/ai-artifacts/${encodeURIComponent(id)}/approve`, {
          method: 'POST',
        }),
      reject: (id: string, reason?: string) =>
        request<AiArtifact>(`/api/v1/ai-artifacts/${encodeURIComponent(id)}/reject`, {
          method: 'POST',
          body: JSON.stringify({ reason: reason ?? null }),
        }),
      archive: (id: string) =>
        request<AiArtifact>(`/api/v1/ai-artifacts/${encodeURIComponent(id)}/archive`, {
          method: 'POST',
        }),
    },
    clients: {
      /** Clients by name, each with its count of open jobs. Recruiter roles only. */
      list: (params?: { status?: ClientStatus; limit?: number }) => {
        const qs = new URLSearchParams();
        if (params?.status) qs.set('status', params.status);
        if (params?.limit != null) qs.set('limit', String(params.limit));
        const suffix = qs.toString() ? `?${qs.toString()}` : '';
        return request<ClientRecord[]>(`/api/v1/clients${suffix}`);
      },
      get: (id: string) => request<ClientRecord>(`/api/v1/clients/${encodeURIComponent(id)}`),
      create: (input: ClientInput & { name: string }) =>
        request<ClientRecord>(`/api/v1/clients`, { method: 'POST', body: JSON.stringify(input) }),
      update: (id: string, input: ClientInput) =>
        request<ClientRecord>(`/api/v1/clients/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify(input),
        }),
      /** People at a client, primary first, each with the job orders they gave (IATS-259). */
      contacts: (clientId: string) =>
        request<ClientContact[]>(`/api/v1/clients/${encodeURIComponent(clientId)}/contacts`),
      addContact: (clientId: string, input: ClientContactInput & { fullName: string }) =>
        request<ClientContact>(`/api/v1/clients/${encodeURIComponent(clientId)}/contacts`, {
          method: 'POST',
          body: JSON.stringify(input),
        }),
      updateContact: (clientId: string, contactId: string, input: ClientContactInput) =>
        request<ClientContact>(
          `/api/v1/clients/${encodeURIComponent(clientId)}/contacts/${encodeURIComponent(contactId)}`,
          { method: 'PATCH', body: JSON.stringify(input) },
        ),
      /** Who gave a job order (its PIC). */
      requestedBy: (jobId: string) =>
        request<RequestedBy>(`/api/v1/jobs/${encodeURIComponent(jobId)}/requested-by`),
      /** Record or clear (contactId null) who gave a job order. */
      setRequestedBy: (jobId: string, contactId: string | null, receivedAt?: string) =>
        request<RequestedBy>(`/api/v1/jobs/${encodeURIComponent(jobId)}/requested-by`, {
          method: 'PUT',
          body: JSON.stringify({ contactId, receivedAt: receivedAt ?? null }),
        }),
    },
    colleagues: {
      /** Staff at your firm, from tenant-auth-service. Recruiter roles only. */
      list: () => request<Colleague[]>(`/api/v1/colleagues`),
    },
    activity: {
      /** Newest first, up to 500. Recruiter roles only. */
      list: (limit?: number) =>
        request<ActivityRecord[]>(
          `/api/v1/activity${limit != null ? `?limit=${encodeURIComponent(String(limit))}` : ''}`,
        ),
    },
    reports: {
      /** Funnel, sources and agent decisions. Recruiter roles only. */
      desk: (days?: number) =>
        request<DeskReport>(
          `/api/v1/reports/desk${days != null ? `?days=${encodeURIComponent(String(days))}` : ''}`,
        ),
      /** application-service: submittals, interviews, starts and queue by desk. */
      desks: (days?: number) =>
        request<DeskMetrics>(
          `/api/v1/reports/desks${days != null ? `?days=${encodeURIComponent(String(days))}` : ''}`,
        ),
      /** job-service: published roles and new clients by desk. */
      deskRoles: (days?: number) =>
        request<DeskRoles>(
          `/api/v1/reports/desk-roles${days != null ? `?days=${encodeURIComponent(String(days))}` : ''}`,
        ),
    },
    m365: {
      status: () => request<M365Status>(`/api/v1/m365`),
      /** Microsoft's sign-in address for this recruiter. */
      connect: () => request<{ url: string }>(`/api/v1/m365/connect`, { method: 'POST' }),
      complete: (code: string, state: string) =>
        request<M365Status>(`/api/v1/m365/connect/complete`, {
          method: 'POST',
          body: JSON.stringify({ code, state }),
        }),
      disconnect: () => request<void>(`/api/v1/m365/connection`, { method: 'DELETE' }),
      /** Sends an approved candidate email from the recruiter's own mailbox, once. */
      send: (artifactId: string, to: string, subject: string) =>
        request<void>(`/api/v1/m365/send`, {
          method: 'POST',
          body: JSON.stringify({ artifactId, to, subject }),
        }),
      sent: (artifactIds: string[]) =>
        request<string[]>(
          `/api/v1/m365/sent?${artifactIds.map((id) => `artifactId=${encodeURIComponent(id)}`).join('&')}`,
        ),
      freeBusy: (emails: string[], start: string, end: string) =>
        request<M365Busy[]>(`/api/v1/m365/free-busy`, {
          method: 'POST',
          body: JSON.stringify({ emails, start, end }),
        }),
    },
    vmsOrders: {
      /** Open requisitions, due soonest first. */
      list: (includeClosed = false) =>
        request<VmsOrder[]>(`/api/v1/vms-orders${includeClosed ? '?includeClosed=true' : ''}`),
      /** Adds a requisition, or updates the one with the same VMS, program and id. */
      upsert: (input: UpsertVmsOrderInput) =>
        request<VmsOrder>(`/api/v1/vms-orders`, { method: 'POST', body: JSON.stringify(input) }),
      close: (id: string) =>
        request<VmsOrder>(`/api/v1/vms-orders/${encodeURIComponent(id)}/close`, { method: 'POST' }),
    },
    placements: {
      /** Newest start first. Recruiter roles only. */
      list: (limit?: number) =>
        request<PlacementRecord[]>(
          `/api/v1/placements${limit != null ? `?limit=${encodeURIComponent(String(limit))}` : ''}`,
        ),
      get: (id: string) => request<PlacementRecord>(`/api/v1/placements/${encodeURIComponent(id)}`),
      /** Only for an application a person has already moved to HIRED. */
      create: (input: CreatePlacementInput) =>
        request<PlacementRecord>(`/api/v1/placements`, {
          method: 'POST',
          body: JSON.stringify(input),
        }),
      update: (
        id: string,
        input: {
          endDate?: string;
          billRate?: number;
          payRate?: number;
          extension?: PlacementExtension;
        },
      ) =>
        request<PlacementRecord>(`/api/v1/placements/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify(input),
        }),
    },
    /** Next steps with a date. Recruiters and firm admins only. Nothing here contacts anyone. */
    nextSteps: {
      /** Open ones by date, then the five finished last. */
      about: (subjectType: NextStepSubject, subjectId: string) =>
        request<NextStep[]>(
          `/api/v1/next-steps?${new URLSearchParams({ subjectType, subjectId }).toString()}`,
        ),
      /** Yours due by a day, oldest first, and how many come later. */
      mine: (until: string) =>
        request<{ due: NextStep[]; later: number }>(
          `/api/v1/next-steps/mine?until=${encodeURIComponent(until)}`,
        ),
      holders: () => request<{ userId: string; openSteps: number }[]>(`/api/v1/next-steps/holders`),
      add: (input: {
        subjectType: NextStepSubject;
        subjectId: string;
        body: string;
        dueOn: string;
      }) =>
        request<NextStep>(`/api/v1/next-steps`, { method: 'POST', body: JSON.stringify(input) }),
      move: (id: string, dueOn: string) =>
        request<NextStep>(`/api/v1/next-steps/${encodeURIComponent(id)}/move`, {
          method: 'POST',
          body: JSON.stringify({ dueOn }),
        }),
      done: (id: string) =>
        request<NextStep>(`/api/v1/next-steps/${encodeURIComponent(id)}/done`, { method: 'POST' }),
      reopen: (id: string) =>
        request<NextStep>(`/api/v1/next-steps/${encodeURIComponent(id)}/reopen`, {
          method: 'POST',
        }),
      /** Moves every open step. Yours, or anyone's for a firm admin. */
      handOver: (fromUserId: string, toUserId: string) =>
        request<{ moved: number }>(`/api/v1/next-steps/handover`, {
          method: 'POST',
          body: JSON.stringify({ fromUserId, toUserId }),
        }),
    },
    /** application-service: client shortlist links (IATS-239, IATS-271). Nothing here sends anything. */
    shortlists: {
      list: (jobId?: string) =>
        request<ShortlistLink[]>(
          `/api/v1/submittals/shortlists${jobId ? `?jobId=${encodeURIComponent(jobId)}` : ''}`,
        ),
      create: (input: CreateShortlistInput) =>
        request<ShortlistCreated>(`/api/v1/submittals/shortlists`, {
          method: 'POST',
          body: JSON.stringify(input),
        }),
      revoke: (id: string) =>
        request<void>(`/api/v1/submittals/shortlists/${encodeURIComponent(id)}/revoke`, {
          method: 'POST',
        }),
      /** Reply-by dates for these submittals, from every open link (not capped by the list). */
      replyBy: (submittalIds: readonly string[]) =>
        request<ShortlistReplyBy[]>(`/api/v1/submittals/shortlists/reply-by`, {
          method: 'POST',
          body: JSON.stringify({ submittalIds }),
        }),
      /** Records that the recruiter opened a reminder in their own mail app. */
      reminded: (id: string) =>
        request<void>(`/api/v1/submittals/shortlists/${encodeURIComponent(id)}/reminded`, {
          method: 'POST',
        }),
      /** Median time to a first answer and late answers over 90 days, this firm's links only. */
      responsiveness: (clientId: string) =>
        request<ClientResponsiveness>(
          `/api/v1/clients/${encodeURIComponent(clientId)}/responsiveness`,
        ),
    },
    submittals: {
      /** Newest first. Recruiter roles only. */
      list: (params?: { status?: SubmittalStatus; limit?: number }) => {
        const qs = new URLSearchParams();
        if (params?.status) qs.set('status', params.status);
        if (params?.limit != null) qs.set('limit', String(params.limit));
        const suffix = qs.toString() ? `?${qs.toString()}` : '';
        return request<SubmittalRecord[]>(`/api/v1/submittals${suffix}`);
      },
      get: (id: string) => request<SubmittalRecord>(`/api/v1/submittals/${encodeURIComponent(id)}`),
      /** Creates it waiting for approval. Nothing goes to the client. */
      create: (input: CreateSubmittalInput) =>
        request<SubmittalRecord>(`/api/v1/submittals`, {
          method: 'POST',
          body: JSON.stringify(input),
        }),
      /** A person approves it; needs getUserId. Records that they sent it to the client. */
      approve: (id: string) =>
        request<SubmittalRecord>(`/api/v1/submittals/${encodeURIComponent(id)}/approve`, {
          method: 'POST',
        }),
      /** Adds or corrects why the client passed. FIT needs a note. Sends nothing. */
      passReason: (id: string, input: { reason: PassReason; note?: string }) =>
        request<SubmittalRecord>(`/api/v1/submittals/${encodeURIComponent(id)}/pass-reason`, {
          method: 'POST',
          body: JSON.stringify(input),
        }),
      clientUpdate: (
        id: string,
        input: {
          status?: SubmittalStatus;
          passReason?: PassReason;
          note?: string;
          /** The client asked for more information: recorded as a question decision. */
          question?: boolean;
        },
      ) =>
        request<SubmittalRecord>(`/api/v1/submittals/${encodeURIComponent(id)}/client-update`, {
          method: 'POST',
          body: JSON.stringify(input),
        }),
      /** Adds the answer to the shortlist links the client already holds. Sends nothing. */
      answerClient: (submittalId: string, answer: string) =>
        request<void>(`/api/v1/submittals/shortlists/answers`, {
          method: 'POST',
          body: JSON.stringify({ submittalId, answer }),
        }),
      withdraw: (id: string, reason?: string) =>
        request<SubmittalRecord>(`/api/v1/submittals/${encodeURIComponent(id)}/withdraw`, {
          method: 'POST',
          body: JSON.stringify({ reason }),
        }),
      /** IATS-273: what would go out, rendered by the server. Sends nothing. */
      previewMail: (id: string, input: SubmittalMailRequest) =>
        request<SubmittalMailPreview>(`/api/v1/submittals/${encodeURIComponent(id)}/mail/preview`, {
          method: 'POST',
          body: JSON.stringify(input),
        }),
      /**
       * Sends exactly the previewed email from the agency's reply subdomain. `approvalToken` comes
       * from the preview; the server refuses anything that differs from it.
       */
      sendMail: (id: string, input: SubmittalMailRequest, approvalToken: string) =>
        request<SubmittalMailSent>(`/api/v1/submittals/${encodeURIComponent(id)}/mail/send`, {
          method: 'POST',
          body: JSON.stringify({ ...input, approved: true, approvalToken }),
        }),
      threads: (id: string) =>
        request<MailThread[]>(`/api/v1/submittals/${encodeURIComponent(id)}/mail/threads`),
      decisions: (id: string) =>
        request<SubmittalDecision[]>(`/api/v1/submittals/${encodeURIComponent(id)}/decisions`),
      /** One-click record of a decision heard by phone or off-thread. */
      logDecision: (id: string, input: LogDecisionInput) =>
        request<SubmittalDecision>(`/api/v1/submittals/${encodeURIComponent(id)}/decisions`, {
          method: 'POST',
          body: JSON.stringify(input),
        }),
      /** A call with no decision yet. Holds chases until it is resolved. */
      logCall: (id: string, note: string) =>
        request<InboundMail>(`/api/v1/submittals/${encodeURIComponent(id)}/calls`, {
          method: 'POST',
          body: JSON.stringify({ note }),
        }),
    },
    mail: {
      domain: () => request<MailDomain>(`/api/v1/mail/domain`),
      registerDomain: (domain: string) =>
        request<MailDomain>(`/api/v1/mail/domain`, {
          method: 'POST',
          body: JSON.stringify({ domain }),
        }),
      verifyDomain: () => request<MailDomain>(`/api/v1/mail/domain/verify`, { method: 'POST' }),
      removeDomain: () => request<void>(`/api/v1/mail/domain`, { method: 'DELETE' }),
      sender: () => request<MailSender>(`/api/v1/mail/sender`),
      saveSender: (input: MailSenderInput) =>
        request<MailSender>(`/api/v1/mail/sender`, { method: 'PUT', body: JSON.stringify(input) }),
      /** Firm administrators only (403 otherwise). Oldest first is up to the caller. */
      erasureReview: {
        list: () => request<ErasureReviewItem[]>(`/api/v1/mail/erasure-review`),
        count: () => request<{ count: number }>(`/api/v1/mail/erasure-review/count`),
        act: (id: string, action: 'delete' | 'redact' | 'dismiss') =>
          request<{ count: number }>(
            `/api/v1/mail/erasure-review/${encodeURIComponent(id)}/${action}`,
            { method: 'POST' },
          ),
      },
      /** 404 or 503 when mail is not set up. */
      waiting: () => request<MailWaiting>(`/api/v1/mail/waiting`),
      inbound: (open = true) => request<InboundMail[]>(`/api/v1/mail/inbound?open=${open}`),
      confirm: (id: string, input: ConfirmInboundInput) =>
        request<InboundMail>(`/api/v1/mail/inbound/${encodeURIComponent(id)}/confirm`, {
          method: 'POST',
          body: JSON.stringify(input),
        }),
      dismiss: (id: string) =>
        request<InboundMail>(`/api/v1/mail/inbound/${encodeURIComponent(id)}/dismiss`, {
          method: 'POST',
        }),
      /** The recruiter's reply on a live thread, sent from Insyght. */
      reply: (threadId: string, body: string) =>
        request<{ messageId: string; sentAt: string }>(
          `/api/v1/mail/threads/${encodeURIComponent(threadId)}/reply`,
          { method: 'POST', body: JSON.stringify({ body }) },
        ),
      wrongMatch: (decisionId: string, note?: string) =>
        request<SubmittalDecision>(
          `/api/v1/mail/decisions/${encodeURIComponent(decisionId)}/wrong-match`,
          { method: 'POST', body: JSON.stringify({ note }) },
        ),
    },
    interviews: {
      /** Scheduled and rescheduled interviews in a window, soonest first. Recruiter roles only. */
      upcoming: (params?: { from?: string; to?: string; limit?: number }) => {
        const qs = new URLSearchParams();
        if (params?.from) qs.set('from', params.from);
        if (params?.to) qs.set('to', params.to);
        if (params?.limit != null) qs.set('limit', String(params.limit));
        const suffix = qs.toString() ? `?${qs.toString()}` : '';
        return request<InterviewRecord[]>(`/api/v1/interviews${suffix}`);
      },
      forApplication: (applicationId: string) =>
        request<InterviewRecord[]>(
          `/api/v1/interviews?applicationId=${encodeURIComponent(applicationId)}`,
        ),
      schedule: (input: {
        applicationId: string;
        type: InterviewType;
        scheduledStart: string;
        scheduledEnd: string;
        location?: string;
        meetingUrl?: string;
        kitId?: string;
      }) =>
        request<InterviewRecord>(`/api/v1/interviews`, {
          method: 'POST',
          body: JSON.stringify(input),
        }),
      get: (id: string) => request<InterviewRecord>(`/api/v1/interviews/${encodeURIComponent(id)}`),
      cancel: (id: string, reason: string) =>
        request<InterviewRecord>(`/api/v1/interviews/${encodeURIComponent(id)}/cancel`, {
          method: 'POST',
          body: JSON.stringify({ reason }),
        }),
      feedback: (id: string) =>
        request<InterviewFeedback[]>(`/api/v1/interviews/${encodeURIComponent(id)}/feedback`),
      submitFeedback: (
        id: string,
        input: {
          overallScore?: number;
          recommendation?: InterviewRecommendation;
          scores?: { area: string; score: number | null; note?: string }[];
          summary?: string;
        },
      ) =>
        request<InterviewFeedback>(`/api/v1/interviews/${encodeURIComponent(id)}/feedback`, {
          method: 'POST',
          body: JSON.stringify(input),
        }),
      panel: (id: string) =>
        request<InterviewPanelStatus>(`/api/v1/interviews/${encodeURIComponent(id)}/panel`),
      setPanel: (id: string, userIds: string[]) =>
        request<InterviewPanelStatus>(`/api/v1/interviews/${encodeURIComponent(id)}/panel`, {
          method: 'PUT',
          body: JSON.stringify({ userIds }),
        }),
      guests: (id: string) =>
        request<InterviewGuest[]>(`/api/v1/interviews/${encodeURIComponent(id)}/guests`),
      /** Invites a client interviewer. The token comes back once; build their link from it. */
      inviteGuest: (id: string, input: { name: string; organization?: string }) =>
        request<{ guest: InterviewGuest; token: string }>(
          `/api/v1/interviews/${encodeURIComponent(id)}/guests`,
          { method: 'POST', body: JSON.stringify(input) },
        ),
      revokeGuest: (id: string, guestId: string) =>
        request<InterviewGuest>(
          `/api/v1/interviews/${encodeURIComponent(id)}/guests/${encodeURIComponent(guestId)}/revoke`,
          { method: 'POST' },
        ),
      /** Ended interviews where the signed-in user still owes a scorecard. */
      scorecardsDue: () => request<InterviewRecord[]>(`/api/v1/interviews/scorecards-due`),
      debrief: (applicationId: string) =>
        request<InterviewDebriefRound[]>(
          `/api/v1/interviews/debrief?applicationId=${encodeURIComponent(applicationId)}`,
        ),
    },
    interviewBookings: {
      forApplication: (applicationId: string) =>
        request<InterviewBookingLink[]>(
          `/api/v1/interview-bookings?applicationId=${encodeURIComponent(applicationId)}`,
        ),
      /** Offers times on a new link. The token comes back once; build the candidate URL from it. */
      offer: (input: {
        applicationId: string;
        type?: InterviewType;
        durationMinutes?: number;
        kitId?: string;
        location?: string;
        panelUserIds?: string[];
        slots: string[];
        expiresInDays?: number;
      }) =>
        request<{ link: InterviewBookingLink; token: string }>(`/api/v1/interview-bookings`, {
          method: 'POST',
          body: JSON.stringify(input),
        }),
      withdraw: (id: string) =>
        request<InterviewBookingLink>(
          `/api/v1/interview-bookings/${encodeURIComponent(id)}/withdraw`,
          { method: 'POST' },
        ),
    },
    interviewKits: {
      /** A job's interview loop in round order. Recruiter roles only. */
      forJob: (jobId: string) =>
        request<InterviewKit[]>(`/api/v1/interview-kits?jobId=${encodeURIComponent(jobId)}`),
      /** The firm's kit library (kits without a job), by name. */
      library: () => request<InterviewKit[]>(`/api/v1/interview-kits`),
      get: (id: string) =>
        request<InterviewKit>(`/api/v1/interview-kits/${encodeURIComponent(id)}`),
      create: (input: InterviewKitInput) =>
        request<InterviewKit>(`/api/v1/interview-kits`, {
          method: 'POST',
          body: JSON.stringify(input),
        }),
      update: (id: string, input: InterviewKitInput) =>
        request<InterviewKit>(`/api/v1/interview-kits/${encodeURIComponent(id)}`, {
          method: 'PUT',
          body: JSON.stringify(input),
        }),
      copyToJob: (id: string, jobId: string) =>
        request<InterviewKit>(`/api/v1/interview-kits/${encodeURIComponent(id)}/copy`, {
          method: 'POST',
          body: JSON.stringify({ jobId }),
        }),
      remove: (id: string) =>
        request<void>(`/api/v1/interview-kits/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    },
    savedJobs: {
      mine: () => request<SavedJob[]>(`/api/v1/candidates/me/saved-jobs`),
      save: (jobId: string) =>
        request<SavedJob>(`/api/v1/candidates/me/saved-jobs`, {
          method: 'POST',
          body: JSON.stringify({ jobId }),
        }),
      remove: (savedId: string) =>
        request<void>(`/api/v1/candidates/me/saved-jobs/${encodeURIComponent(savedId)}`, {
          method: 'DELETE',
        }),
    },
  };
}

/** Legacy POST search (free-form filters). Prefer `searchJobsGet`. */
export async function searchJobs(
  options: SearchGatewayClientOptions,
  body: JobSearchRequest,
): Promise<JobSearchResponse> {
  const baseUrl = options.baseUrl.replace(/\/$/, '');
  const payload = {
    query: body.query ?? '',
    filters: body.filters ?? {},
    limit: body.limit ?? 25,
  };
  const res = await fetch(`${baseUrl}/v1/search/jobs`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Jobocate-Tenant-Id': options.tenantId,
    },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new JobocateHttpError(`HTTP ${res.status}`, res.status, text);
  }
  return JSON.parse(text) as JobSearchResponse;
}

/** Typed GET search via the search-gateway. Use this from new screens. */
export async function searchJobsGet(
  options: SearchGatewayClientOptions,
  params: JobSearchGetParams,
): Promise<JobSearchResponse> {
  const baseUrl = options.baseUrl.replace(/\/$/, '');
  const url = new URL(`${baseUrl}/v1/search/jobs`);
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) {
      for (const v of value) url.searchParams.append(key, String(v));
    } else {
      url.searchParams.set(key, String(value));
    }
  }
  const res = await fetch(url.toString(), {
    headers: { 'X-Jobocate-Tenant-Id': options.tenantId },
  });
  const text = await res.text();
  if (!res.ok) {
    throw new JobocateHttpError(`HTTP ${res.status}`, res.status, text);
  }
  return JSON.parse(text) as JobSearchResponse;
}

export async function autocompleteJobs(
  options: SearchGatewayClientOptions,
  q: string,
  limit = 10,
): Promise<AutocompleteSuggestion[]> {
  const baseUrl = options.baseUrl.replace(/\/$/, '');
  const url = new URL(`${baseUrl}/v1/search/jobs/autocomplete`);
  url.searchParams.set('q', q);
  url.searchParams.set('limit', String(limit));
  const res = await fetch(url.toString(), {
    headers: { 'X-Jobocate-Tenant-Id': options.tenantId },
  });
  const text = await res.text();
  if (!res.ok) {
    throw new JobocateHttpError(`HTTP ${res.status}`, res.status, text);
  }
  const parsed = JSON.parse(text) as { suggestions?: AutocompleteSuggestion[] };
  return parsed.suggestions ?? [];
}
