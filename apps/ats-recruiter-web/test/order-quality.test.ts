import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkJobOrder, exclusionaryWording, orderCheckSummary } from '../src/lib/jobs/order-quality.ts';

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
  assert.match(orderCheckSummary(c), /^All 8 checks met/);
});

test('an empty order lists every gap, the ones that weaken matching first', () => {
  const c = checkJobOrder({ skills: [] });
  assert.equal(c.met, 1, 'only the wording check passes, as there is no wording');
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
  assert.match(orderCheckSummary(c), /^6 of 8 checks met/);
});

test('a remote policy alone counts as a location', () => {
  const c = checkJobOrder({ ...full, locationCity: null, locationRegion: null, locationCountry: null });
  assert.equal(c.gaps.length, 0);
});

test('wording that screens people out is flagged with what to say instead', () => {
  const c = checkJobOrder({
    ...full,
    title: 'Salesman',
    description: 'x'.repeat(250) + ' Canadian experience required. Native English speaker. Young, energetic team.',
  });
  assert.deepEqual(c.gaps.map((g) => [g.tone, g.label]), [['fix', 'Wording that could exclude people']]);
  assert.match(c.gaps[0]!.ask, /"Canadian experience"/);
  assert.match(c.gaps[0]!.ask, /"Native English speaker" \(say "fluent in" the language\)/);
  assert.match(c.gaps[0]!.ask, /"Young, energetic"/);
  assert.match(c.gaps[0]!.ask, /"Salesman"/);
});

test('ordinary job wording is not flagged', () => {
  for (const text of [
    'Sales representative for a young company? No: we sell to youth sports leagues.',
    'You will work with Canadian clients. Fluent English. Under 10 direct reports.',
    'The team lead will review your work. Foreman experience on residential sites.',
    'Licensed forklift operator. Lifts under 25 kg.',
  ]) {
    const found = exclusionaryWording(text).map((f) => f.found.toLowerCase());
    assert.deepEqual(found, [], text);
  }
  assert.deepEqual(exclusionaryWording('Plain description of the work, 5 years of Java.'), []);
  assert.equal(exclusionaryWording('Applicants under the age of 25 preferred.')[0]?.found, 'under the age of 25');
});
