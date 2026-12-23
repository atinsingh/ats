import assert from 'node:assert/strict';
import { test } from 'node:test';

import { responsivenessText } from '../src/lib/clients/responsiveness.ts';

const r = {
  windowDays: 90,
  links: 4,
  answered: 3,
  medianHoursToFirstAnswer: 48,
  answeredLate: 1,
  unansweredLate: 0,
};

test('says how long the client usually takes and how often they are late', () => {
  assert.equal(responsivenessText(r), 'Usually answers in about 2 days · 1 late in 90 days');
  assert.equal(
    responsivenessText({ ...r, medianHoursToFirstAnswer: 30 }),
    'Usually answers in about a day · 1 late in 90 days',
  );
  assert.equal(
    responsivenessText({ ...r, medianHoursToFirstAnswer: 5.4 }),
    'Usually answers in about 5 hours · 1 late in 90 days',
  );
  assert.equal(
    responsivenessText({ ...r, medianHoursToFirstAnswer: 0.3 }),
    'Usually answers within the hour · 1 late in 90 days',
  );
  assert.equal(
    responsivenessText({ ...r, answeredLate: 0 }),
    'Usually answers in about 2 days · none late in 90 days',
  );
  assert.equal(
    responsivenessText({ ...r, answeredLate: 1, unansweredLate: 2 }),
    'Usually answers in about 2 days · 3 late in 90 days, 2 still unanswered',
  );
});

test('says nothing it cannot back up', () => {
  assert.equal(
    responsivenessText({ ...r, links: 0, answered: 0, medianHoursToFirstAnswer: null }),
    null,
  );
  assert.equal(
    responsivenessText({
      ...r,
      links: 2,
      answered: 0,
      medianHoursToFirstAnswer: null,
      answeredLate: 0,
      unansweredLate: 1,
    }),
    'No shortlist answered yet in 90 days · 1 late in 90 days, 1 still unanswered',
  );
});
