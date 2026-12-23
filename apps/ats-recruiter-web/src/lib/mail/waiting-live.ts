import type { RecruiterConfig } from '../recruiter-config';
import { parseWaiting, type MailWaiting } from '../submittals/chase';

/**
 * Server-side read of `GET /api/v1/mail/waiting` (IATS-273). Null when application-service is not
 * configured, mail is not set up (404, 503), or the answer could not be read.
 */
export async function loadWaiting(cfg: RecruiterConfig): Promise<MailWaiting | null> {
  if (!cfg.applicationServiceUrl) return null;
  try {
    const res = await fetch(`${cfg.applicationServiceUrl.replace(/\/$/, '')}/api/v1/mail/waiting`, {
      headers: cfg.headers,
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return parseWaiting(await res.json());
  } catch {
    return null;
  }
}
