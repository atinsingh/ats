/**
 * Sign-in settings for the recruiter app (Keycloak, OIDC authorization code + PKCE).
 *
 * When RECRUITER_OIDC_ISSUER is unset the app runs in local demo mode: no sign-in, and calls carry
 * the demo firm and user as dev headers, which only a local service accepts. Any shared or hosted
 * environment must set the issuer; hosted services refuse dev headers (IATS-215).
 */
export type AuthConfig = {
  /** Issuer the browser is sent to, and the `iss` the services expect. */
  issuer: string;
  /** Where this server reaches Keycloak; differs from `issuer` inside Docker Compose. */
  backchannelIssuer: string;
  clientId: string;
  /** Public URL of this app, used for redirect URIs. */
  appUrl: string;
  /** Encrypts the session cookie. At least 32 characters. */
  sessionSecret: string;
};

export function readAuthConfig(env: Record<string, string | undefined> = process.env): AuthConfig | null {
  const issuer = trimSlash(env.RECRUITER_OIDC_ISSUER);
  if (!issuer) return null;
  const sessionSecret = env.RECRUITER_SESSION_SECRET?.trim() ?? '';
  if (sessionSecret.length < 32) {
    throw new Error('RECRUITER_SESSION_SECRET must be set (32+ characters) when RECRUITER_OIDC_ISSUER is set');
  }
  return {
    issuer,
    backchannelIssuer: trimSlash(env.RECRUITER_OIDC_BACKCHANNEL_ISSUER) ?? issuer,
    clientId: env.RECRUITER_OIDC_CLIENT_ID?.trim() || 'insyght-recruiter-web',
    appUrl: trimSlash(env.RECRUITER_APP_URL) ?? 'http://localhost:3001',
    sessionSecret,
  };
}

export function endpoints(cfg: AuthConfig) {
  const front = `${cfg.issuer}/protocol/openid-connect`;
  const back = `${cfg.backchannelIssuer}/protocol/openid-connect`;
  return {
    authorize: `${front}/auth`,
    logout: `${front}/logout`,
    token: `${back}/token`,
    callback: `${cfg.appUrl}/auth/callback`,
  };
}

/** Only same-site paths are allowed after sign-in, never another origin. */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return '/recruiter/today';
  return next;
}

function trimSlash(v: string | undefined): string | null {
  const t = v?.trim();
  return t ? t.replace(/\/+$/, '') : null;
}
