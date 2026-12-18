import fs from 'node:fs';
import path from 'node:path';

/** Values from infra/test-env/.env, overridable by the process environment. */
function readEnvFile(): Record<string, string> {
  const file = path.resolve(__dirname, '../../infra/test-env/.env');
  if (!fs.existsSync(file)) return {};
  const out: Record<string, string> = {};
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

const file = readEnvFile();
export const env = (k: string, fallback?: string): string => {
  const v = process.env[k] ?? file[k] ?? fallback;
  if (v === undefined) throw new Error(`${k} is not set; start the test environment with scripts/test-env/up.sh`);
  return v;
};

export const RECRUITER_URL = process.env.E2E_RECRUITER_URL ?? 'http://localhost:3001';
export const PORTAL_URL = process.env.E2E_PORTAL_URL ?? env('PUBLIC_PORTAL_URL', 'http://localhost:3000');
export const KEYCLOAK_URL = process.env.E2E_KEYCLOAK_URL ?? 'http://127.0.0.1:8180';
export const DEMO_TENANT = '11111111-1111-1111-1111-111111111111';
