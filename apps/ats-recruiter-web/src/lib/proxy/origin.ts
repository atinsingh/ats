/**
 * IATS-231: cross-site request check for the recruiter proxy. The sign-in cookie is SameSite=Lax,
 * and the portal and recruiter apps are sibling subdomains (the same "site"), so the browser would
 * still send it on a request made from a portal page. A write is allowed only from this app's own
 * pages: Sec-Fetch-Site must be same-origin when sent, and Origin must name this host when sent.
 * Reads (GET, HEAD) are never refused here.
 */
export type OriginInput = {
  method: string;
  origin: string | null;
  secFetchSite: string | null;
  host: string | null;
};

export function crossSiteWrite({ method, origin, secFetchSite, host }: OriginInput): boolean {
  const m = method.toUpperCase();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return false;
  if (secFetchSite && secFetchSite !== 'same-origin') return true;
  if (origin) {
    if (origin === 'null' || !host) return true;
    try {
      return new URL(origin).host.toLowerCase() !== host.toLowerCase();
    } catch {
      return true;
    }
  }
  return false;
}
