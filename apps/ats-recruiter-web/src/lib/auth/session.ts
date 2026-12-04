/**
 * The signed-in person's session, kept in an encrypted cookie (AES-GCM, Web Crypto so it also runs
 * in middleware). Keycloak tokens are large, so the value is split across numbered cookies.
 */
export type Session = {
  accessToken: string;
  refreshToken: string;
  /** Access token expiry, epoch seconds. */
  expiresAt: number;
  /** Refresh token expiry, epoch seconds. */
  refreshExpiresAt: number;
  userId: string;
  tenantId: string;
  name: string;
  roles: string[];
  /** Lets sign-out end the Keycloak session without asking again. */
  idToken?: string;
};

export const SESSION_COOKIE = 'insyght_session';
export const LOGIN_COOKIE = 'insyght_login';
const CHUNK = 3500;
const MAX_CHUNKS = 6;

const enc = new TextEncoder();
const dec = new TextDecoder();

async function key(secret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(secret));
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function seal(value: unknown, secret: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(secret), enc.encode(JSON.stringify(value)));
  const out = new Uint8Array(iv.length + data.byteLength);
  out.set(iv);
  out.set(new Uint8Array(data), iv.length);
  return toB64Url(out);
}

export async function unseal<T>(sealed: string, secret: string): Promise<T | null> {
  try {
    const raw = fromB64Url(sealed);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12) }, await key(secret), raw.slice(12));
    return JSON.parse(dec.decode(plain)) as T;
  } catch {
    return null;
  }
}

export type CookieReader = { get(name: string): { value: string } | undefined };
export type CookieWriter = {
  set(name: string, value: string, opts: Record<string, unknown>): unknown;
};

export async function readSession(cookies: CookieReader, secret: string): Promise<Session | null> {
  const count = Number(cookies.get(SESSION_COOKIE)?.value ?? '0');
  if (!Number.isInteger(count) || count < 1 || count > MAX_CHUNKS) return null;
  let sealed = '';
  for (let i = 0; i < count; i++) {
    const part = cookies.get(`${SESSION_COOKIE}.${i}`)?.value;
    if (!part) return null;
    sealed += part;
  }
  return unseal<Session>(sealed, secret);
}

export function cookieOptions(secure: boolean, maxAge: number) {
  return { httpOnly: true, secure, sameSite: 'lax' as const, path: '/', maxAge };
}

/** Name/value pairs to set; empty value with maxAge 0 clears. */
export async function sessionCookies(session: Session | null, secret: string): Promise<Array<[string, string]>> {
  const out: Array<[string, string]> = [];
  if (!session) {
    out.push([SESSION_COOKIE, '']);
    for (let i = 0; i < MAX_CHUNKS; i++) out.push([`${SESSION_COOKIE}.${i}`, '']);
    return out;
  }
  const sealed = await seal(session, secret);
  const parts = Math.ceil(sealed.length / CHUNK);
  if (parts > MAX_CHUNKS) throw new Error('session too large');
  out.push([SESSION_COOKIE, String(parts)]);
  for (let i = 0; i < MAX_CHUNKS; i++) out.push([`${SESSION_COOKIE}.${i}`, i < parts ? sealed.slice(i * CHUNK, (i + 1) * CHUNK) : '']);
  return out;
}

export async function writeSession(
  jar: CookieWriter,
  session: Session | null,
  secret: string,
  secure: boolean,
): Promise<void> {
  const maxAge = session ? Math.max(0, session.refreshExpiresAt - Math.floor(Date.now() / 1000)) : 0;
  for (const [name, value] of await sessionCookies(session, secret)) {
    jar.set(name, value, cookieOptions(secure, value ? maxAge : 0));
  }
}

/** Builds a session from a Keycloak token response. The services verify the token itself. */
export function sessionFromTokens(t: TokenResponse, now = Math.floor(Date.now() / 1000)): Session {
  const claims = decodeJwtPayload(t.access_token);
  const tenantId = typeof claims.tenant_id === 'string' ? claims.tenant_id : '';
  if (!tenantId) throw new Error('This account has no firm (tenant_id) set in Keycloak.');
  const realm = claims.realm_access as { roles?: unknown } | undefined;
  return {
    accessToken: t.access_token,
    refreshToken: t.refresh_token ?? '',
    expiresAt: now + (t.expires_in ?? 300),
    refreshExpiresAt: now + (t.refresh_expires_in ?? t.expires_in ?? 300),
    userId: String(claims.sub ?? ''),
    tenantId,
    name: String(claims.name ?? claims.preferred_username ?? 'Signed in'),
    roles: Array.isArray(realm?.roles) ? realm.roles.filter((r): r is string => typeof r === 'string') : [],
    ...(t.id_token ? { idToken: t.id_token } : {}),
  };
}

export type TokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  refresh_expires_in?: number;
  id_token?: string;
};

export function decodeJwtPayload(jwt: string): Record<string, unknown> {
  const part = jwt.split('.')[1];
  if (!part) throw new Error('not a JWT');
  return JSON.parse(dec.decode(fromB64Url(part))) as Record<string, unknown>;
}

export function toB64Url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromB64Url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function pkcePair(): Promise<{ verifier: string; challenge: string }> {
  const verifier = toB64Url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = toB64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(verifier))));
  return { verifier, challenge };
}

export function randomState(): string {
  return toB64Url(crypto.getRandomValues(new Uint8Array(16)));
}
