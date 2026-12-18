import fs from 'node:fs';
import path from 'node:path';

import { expect, test } from '@playwright/test';

/**
 * No stack needed. All services share one Postgres database with their own Flyway history table.
 * A service that starts after another finds a non-empty schema; unless it baselines at 0 it skips
 * its own V1 and fails to start (IATS-246).
 */
const SERVICES = path.resolve(__dirname, '../../services-java');

function migrationDirs(): { service: string; dir: string; yml: string }[] {
  return fs
    .readdirSync(SERVICES)
    .map((service) => ({
      service,
      dir: path.join(SERVICES, service, 'src/main/resources/db/migration'),
      yml: path.join(SERVICES, service, 'src/main/resources/application.yml'),
    }))
    .filter((s) => fs.existsSync(s.dir));
}

test('every service with migrations baselines at version 0 on the shared database', () => {
  for (const s of migrationDirs()) {
    const yml = fs.readFileSync(s.yml, 'utf8');
    expect(yml, `${s.service} application.yml`).toMatch(/baseline-on-migrate:\s*true/);
    expect(yml, `${s.service} application.yml`).toMatch(/baseline-version:\s*0\b/);
  }
});

test('migration versions are unique and history tables do not collide', () => {
  const tables = new Map<string, string>();
  for (const s of migrationDirs()) {
    const versions = fs
      .readdirSync(s.dir)
      .map((f) => f.match(/^V(\d+(?:_\d+)?)__/)?.[1])
      .filter((v): v is string => !!v);
    expect(new Set(versions).size, `${s.service} has duplicate migration versions`).toBe(versions.length);
    const table = fs.readFileSync(s.yml, 'utf8').match(/^\s*table:\s*(\S+)/m)?.[1] ?? 'flyway_schema_history';
    expect(tables.get(table), `${s.service} and ${tables.get(table)} share ${table}`).toBeUndefined();
    tables.set(table, s.service);
  }
});

test('no two services create the same table', () => {
  const owner = new Map<string, string>();
  for (const s of migrationDirs()) {
    for (const f of fs.readdirSync(s.dir)) {
      const sql = fs.readFileSync(path.join(s.dir, f), 'utf8');
      for (const m of sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?([a-z_][a-z0-9_]*)/gi)) {
        const t = m[1].toLowerCase();
        const prev = owner.get(t);
        expect(prev === undefined || prev === s.service, `${t} created by ${prev} and ${s.service}`).toBe(true);
        owner.set(t, s.service);
      }
    }
  }
});
