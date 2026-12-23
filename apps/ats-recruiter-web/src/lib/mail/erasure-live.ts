import type { RecruiterConfig } from '../recruiter-config';
import { parseCount } from './erasure-review';

/** Today's count of mail to check after an erasure. Null on 403, 404, errors or no service. */
export async function loadErasureCount(cfg: RecruiterConfig): Promise<number | null> {
  if (!cfg.applicationServiceUrl) return null;
  try {
    const res = await fetch(
      `${cfg.applicationServiceUrl.replace(/\/$/, '')}/api/v1/mail/erasure-review/count`,
      { headers: cfg.headers, cache: 'no-store' },
    );
    if (!res.ok) return null;
    return parseCount(res.status, await res.json());
  } catch {
    return null;
  }
}
