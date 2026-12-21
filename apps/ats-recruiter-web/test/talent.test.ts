import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  buildString,
  cleanTerms,
  openUrl,
  orGroup,
  partsProblem,
  splitMust,
  splitTerms,
  toParts,
  toText,
  type SearchParts,
} from '../src/lib/talent/talent.ts';

const parts: SearchParts = {
  titles: ['java developer', 'java engineer', 'backend engineer'],
  skills: [['spring boot', 'springboot'], ['kafka']],
  exclude: ['intern', 'student', 'principal architect'],
  locations: ['Mississauga, ON', 'Toronto, ON'],
};

test('terms are cleaned, quoted when they have spaces, and grouped with OR', () => {
  assert.deepEqual(cleanTerms(['  Kafka ', 'kafka', '"spring  boot', '']), [
    'Kafka',
    'spring boot',
  ]);
  assert.deepEqual(splitTerms('java, "java engineer" , ,Java'), ['java', 'java engineer']);
  assert.equal(orGroup(['kafka']), 'kafka');
  assert.equal(orGroup(['spring boot', 'springboot']), '("spring boot" OR springboot)');
  assert.equal(orGroup([]), '');
});

test('each source gets its own syntax from the same parts', () => {
  assert.equal(
    buildString(parts, 'linkedin'),
    '("java developer" OR "java engineer" OR "backend engineer") AND ("spring boot" OR springboot) AND kafka NOT (intern OR student OR "principal architect")',
  );
  assert.equal(
    buildString(parts, 'xray'),
    'site:linkedin.com/in ("java developer" OR "java engineer" OR "backend engineer") ("spring boot" OR springboot) kafka ("Mississauga, ON" OR "Toronto, ON") -intern -student -"principal architect" -intitle:jobs -recruiter',
  );
  assert.match(buildString(parts, 'indeed'), /^title:\("java developer"/);
  assert.match(buildString(parts, 'dice'), /AND \("Mississauga, ON" OR "Toronto, ON"\)$/);
});

test('LinkedIn and Google open with the search in the address, safely encoded', () => {
  const url = new URL(openUrl('linkedin', '"c++" AND (r&d OR java)'));
  assert.equal(url.searchParams.get('keywords'), '"c++" AND (r&d OR java)');
  assert.equal(new URL(openUrl('xray', 'a&b=c #1')).searchParams.get('q'), 'a&b=c #1');
});

test('a search needs at least one title or must-have', () => {
  const bare: SearchParts = { titles: [], skills: [['kafka']], exclude: [], locations: [] };
  assert.equal(partsProblem({ ...bare, skills: [[' ']] }), 'Add at least one title or skill.');
  assert.equal(partsProblem(bare), null);
  assert.equal(partsProblem(parts), null);
});

test('what is typed becomes must-haves, with "or" for alternatives', () => {
  assert.deepEqual(splitMust('Java, spring boot or springboot,, Oracle OR Postgres '), [
    ['Java'],
    ['spring boot', 'springboot'],
    ['Oracle', 'Postgres'],
  ]);
  assert.deepEqual(toParts(toText(parts)), parts);
});
