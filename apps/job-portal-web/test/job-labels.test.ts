import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  countryLabel,
  dollarsToCents,
  employmentLabel,
  remoteLabel,
  salaryText,
} from '../src/lib/jobs/labels.ts';

test('codes become words, including ones we have not seen', () => {
  assert.equal(employmentLabel('FULL_TIME'), 'Full time');
  assert.equal(employmentLabel('PER_DIEM'), 'Per diem');
  assert.equal(remoteLabel('ONSITE'), 'On site');
  assert.equal(countryLabel('CA'), 'Canada');
  assert.equal(countryLabel('Canada'), 'Canada');
});

test('people type dollars; the search gets cents', () => {
  assert.equal(dollarsToCents('80,000'), 8_000_000);
  assert.equal(dollarsToCents('$95000'), 9_500_000);
  assert.equal(dollarsToCents(''), null);
  assert.equal(dollarsToCents('lots'), null);
  assert.equal(dollarsToCents('-5'), null);
});

test('pay is shown only when the job names it', () => {
  assert.equal(salaryText(8_000_000, 9_500_000, 'CAD'), 'CA$80,000 to CA$95,000');
  assert.equal(salaryText(8_000_000, null, 'USD'), 'From $80,000');
  assert.equal(salaryText(undefined, undefined, 'CAD'), null);
  assert.equal(salaryText(0, 0, 'CAD'), null);
});
