import assert from 'node:assert/strict';
import { test } from 'node:test';

import { applyLink, employmentLabel, jobDate, remoteLabel, sourceLabel } from '../src/lib/jobs/display.ts';

test('employment and remote values read as words, never raw codes', () => {
  assert.equal(employmentLabel('CONTRACT'), 'Contract');
  assert.equal(employmentLabel('FULL_TIME'), 'Full time');
  assert.equal(employmentLabel('SOMETHING_NEW'), 'Something new');
  assert.equal(employmentLabel(null), '—');
  assert.equal(remoteLabel('HYBRID'), 'Hybrid');
  assert.equal(remoteLabel('ONSITE'), 'On site');
});

test('dates use the firm time zone and a month name', () => {
  // 04:47 UTC on Dec 4 is still Dec 3 in Toronto.
  assert.equal(jobDate('2026-12-04T04:47:31Z', 'America/Toronto'), 'Dec 3, 2026');
  assert.equal(jobDate(null, 'America/Toronto'), '—');
  assert.equal(jobDate('not a date', 'America/Toronto'), '—');
});

test('apply link only for a published job with a portal address', () => {
  assert.equal(
    applyLink('https://apply.example/', 'abc', 'PUBLISHED'),
    'https://apply.example/apply/abc',
  );
  assert.equal(applyLink('https://apply.example', 'abc', 'DRAFT'), null);
  assert.equal(applyLink('', 'abc', 'PUBLISHED'), null);
  assert.equal(applyLink(null, 'abc', 'PUBLISHED'), null);
});

test('application sources read as words', () => {
  assert.equal(sourceLabel('APPLY_LINK'), 'Apply link');
  assert.equal(sourceLabel('IMPORT'), 'Added by a recruiter');
  assert.equal(sourceLabel('SOMETHING_NEW'), 'Something new');
  assert.equal(sourceLabel(null), '—');
});
