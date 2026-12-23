import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { initials } from '../src/lib/names/initials.ts';

const fixture = JSON.parse(
  readFileSync(
    new URL('../../../packages/shared-contracts/fixtures/name-initials.json', import.meta.url),
    'utf8',
  ),
) as { cases: { name: string; initials: string; nfd?: boolean }[] };

test('initials match the server on the shared fixtures (IATS-271)', () => {
  assert.ok(fixture.cases.length > 5);
  for (const c of fixture.cases) {
    const name = c.nfd ? c.name.normalize('NFD') : c.name;
    assert.equal(initials(name), c.initials, c.name);
  }
});
