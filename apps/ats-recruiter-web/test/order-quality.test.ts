import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkJobOrder, orderCheckSummary } from '../src/lib/jobs/order-quality.ts';

const full = {
  description: 'x'.repeat(250),
  qualifications: 'AWS certification',
  employmentType: 'CONTRACT',
  remotePolicy: 'HYBRID',
  experienceMinYears: 5,
  salaryMinCents: 9_000_000,
  salaryMaxCents: 11_000_000,
  location: null,
  locationCity: 'Toronto',
  locationRegion: 'ON',
  locationCountry: 'CA',
  skills: ['Java', 'Spring', 'Kafka'],
};

test('a complete order passes every check', () => {
  const c = checkJobOrder(full);
  assert.equal(c.gaps.length, 0);
  assert.equal(c.met, c.total);
  assert.match(orderCheckSummary(c), /^All 7 checks met/);
});

test('an empty order lists every gap, the ones that weaken matching first', () => {
  const c = checkJobOrder({ skills: [] });
  assert.equal(c.met, 0);
  assert.deepEqual(
    c.gaps.map((g) => g.label),
    [
      'No skills listed',
      'No pay range',
      'No location or remote policy',
      'No minimum years',
      'Employment type not set',
      'Thin description',
      'No qualifications',
    ],
  );
  assert.ok(c.gaps.every((g) => g.ask.endsWith('?') || g.ask.endsWith('.')));
});

test('few skills and a wide range are questions, not fixes', () => {
  const c = checkJobOrder({ ...full, skills: ['Java', ' '], salaryMinCents: 5_000_000, salaryMaxCents: 9_000_000 });
  assert.deepEqual(
    c.gaps.map((g) => [g.tone, g.label]),
    [
      ['ask', 'Only 1 skill listed'],
      ['ask', 'Pay range is very wide'],
    ],
  );
  assert.match(orderCheckSummary(c), /^5 of 7 checks met/);
});

test('a remote policy alone counts as a location', () => {
  const c = checkJobOrder({ ...full, locationCity: null, locationRegion: null, locationCountry: null });
  assert.equal(c.gaps.length, 0);
});
