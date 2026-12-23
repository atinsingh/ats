import { cookies } from 'next/headers';

import { readAuthConfig } from './auth/config.ts';
import { readSession, type Session } from './auth/session.ts';

/**
 * Server-only config for the recruiter web app.
 *
 * Signed in (RECRUITER_OIDC_ISSUER set): the firm and person come from the Keycloak session, and
 * every service call carries the person's token. Local demo mode (issuer unset): one demo firm and
 * recruiter from env, sent as dev headers that only a local service accepts.
 */
export type RecruiterConfig = {
  jobServiceUrl: string | null;
  applicationServiceUrl: string | null;
  candidateServiceUrl: string | null;
  /** tenant-auth-service, for colleague names. */
  authServiceUrl: string | null;
  searchGatewayUrl: string | null;
  /** The public job portal, for candidate booking and client scorecard links. */
  jobPortalUrl: string | null;
  /**
   * The firm's name, shown to clients on shortlist links (IATS-271). Server config until firm
   * settings exist; null leaves it off the link.
   */
  firmName: string | null;
  /** A real model writes drafts. False on the template stub, whose text is not worth offering. */
  aiDrafts: boolean;
  tenantId: string;
  recruiterUserId: string;
  /** Bearer token when signed in; undefined in local demo mode. */
  accessToken?: string;
  /** Identity headers for server-side calls: Authorization, or the demo dev headers. */
  headers: Record<string, string>;
  /** Same-origin addresses for browser-side calls (see app/api/svc). */
  browser: { job: string; application: string; candidate: string; auth: string };
  /** The signed-in person, when there is one. */
  session: Pick<Session, 'name' | 'roles'> | null;
};

const DEMO_TENANT = '11111111-1111-1111-1111-111111111111';
const DEMO_RECRUITER = '33333333-3333-3333-3333-333333333301';

const BROWSER = {
  job: '/api/svc/job',
  application: '/api/svc/application',
  candidate: '/api/svc/candidate',
  auth: '/api/svc/auth',
};

export async function readRecruiterConfig(): Promise<RecruiterConfig> {
  const urls = {
    jobServiceUrl: nullIfEmpty(
      process.env.JOB_SERVICE_URL ??
        process.env.NEXT_PUBLIC_JOB_SERVICE_URL ??
        process.env.NEXT_PUBLIC_API_BASE_URL,
    ),
    applicationServiceUrl: nullIfEmpty(
      process.env.APPLICATION_SERVICE_URL ??
        process.env.NEXT_PUBLIC_APPLICATION_SERVICE_URL ??
        process.env.NEXT_PUBLIC_API_BASE_URL,
    ),
    candidateServiceUrl: nullIfEmpty(
      process.env.CANDIDATE_SERVICE_URL ??
        process.env.NEXT_PUBLIC_CANDIDATE_SERVICE_URL ??
        process.env.NEXT_PUBLIC_API_BASE_URL,
    ),
    authServiceUrl: nullIfEmpty(
      process.env.AUTH_SERVICE_URL ??
        process.env.NEXT_PUBLIC_AUTH_SERVICE_URL ??
        process.env.NEXT_PUBLIC_API_BASE_URL,
    ),
    searchGatewayUrl: nullIfEmpty(process.env.SEARCH_GATEWAY_URL),
    jobPortalUrl: nullIfEmpty(process.env.NEXT_PUBLIC_JOB_PORTAL_URL),
    firmName: process.env.RECRUITER_FIRM_NAME?.trim().slice(0, 120) || null,
    aiDrafts: process.env.AI_GATEWAY?.trim().toLowerCase() === 'litellm',
  };
  const auth = readAuthConfig();
  if (auth) {
    const session = await readSession(await cookies(), auth.sessionSecret);
    // Middleware sends anyone without a session to sign in; an empty identity here fails closed.
    return {
      ...urls,
      tenantId: session?.tenantId ?? '',
      recruiterUserId: session?.userId ?? '',
      accessToken: session?.accessToken,
      headers: session ? { Authorization: `Bearer ${session.accessToken}` } : {},
      browser: BROWSER,
      session: session ? { name: session.name, roles: session.roles } : null,
    };
  }
  const tenantId = process.env.RECRUITER_TENANT_ID ?? DEMO_TENANT;
  const recruiterUserId = process.env.RECRUITER_DEMO_USER_ID ?? DEMO_RECRUITER;
  return {
    ...urls,
    tenantId,
    recruiterUserId,
    headers: { 'X-Jobocate-Tenant-Id': tenantId, 'X-Jobocate-User-Id': recruiterUserId },
    browser: BROWSER,
    session: null,
  };
}

/** Server-side base URL for a proxied service name. */
export function serviceBase(cfg: RecruiterConfig, service: string): string | null {
  switch (service) {
    case 'job':
      return cfg.jobServiceUrl;
    case 'application':
      return cfg.applicationServiceUrl;
    case 'candidate':
      return cfg.candidateServiceUrl;
    case 'auth':
      return cfg.authServiceUrl;
    default:
      return null;
  }
}

function nullIfEmpty(v: string | undefined): string | null {
  if (!v) return null;
  const trimmed = v.trim();
  return trimmed.length === 0 ? null : trimmed.replace(/\/$/, '');
}
