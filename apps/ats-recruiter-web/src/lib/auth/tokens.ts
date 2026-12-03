import { endpoints, type AuthConfig } from './config.ts';
import type { TokenResponse } from './session.ts';

async function tokenCall(cfg: AuthConfig, body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(endpoints(cfg).token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: cfg.clientId, ...body }),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`token endpoint answered ${res.status}`);
  return (await res.json()) as TokenResponse;
}

export function exchangeCode(cfg: AuthConfig, code: string, verifier: string) {
  return tokenCall(cfg, {
    grant_type: 'authorization_code',
    code,
    code_verifier: verifier,
    redirect_uri: endpoints(cfg).callback,
  });
}

export function refresh(cfg: AuthConfig, refreshToken: string) {
  return tokenCall(cfg, { grant_type: 'refresh_token', refresh_token: refreshToken });
}
