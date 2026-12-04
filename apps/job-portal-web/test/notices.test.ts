import assert from 'node:assert/strict';
import { test } from 'node:test';

import { extraNotices, jurisdictionOf } from '../src/lib/apply/notices.ts';

test('places map to their rules', () => {
  assert.equal(jurisdictionOf('New York, NY'), 'NYC');
  assert.equal(jurisdictionOf('Brooklyn'), 'NYC');
  assert.equal(jurisdictionOf('Chicago, IL'), 'IL');
  assert.equal(jurisdictionOf('Denver, CO'), 'CO');
  assert.equal(jurisdictionOf('San Francisco, CA'), 'CA');
  assert.equal(jurisdictionOf('Toronto, ON'), 'ON');
  assert.equal(jurisdictionOf('Montréal, QC'), 'QC');
  assert.equal(jurisdictionOf('Vancouver, BC'), null);
  assert.equal(jurisdictionOf('Toronto, Canada'), 'ON');
  assert.equal(jurisdictionOf(''), null);
  assert.equal(jurisdictionOf(null), null);
});

test('Canada is not read as California', () => {
  assert.equal(jurisdictionOf('Remote, Canada'), null);
});

test('notices', () => {
  assert.equal(extraNotices('New York, NY').length, 2);
  assert.match(extraNotices('Chicago, IL')[0]!, /Illinois/);
  assert.deepEqual(extraNotices('Toronto, ON'), []);
  assert.deepEqual(extraNotices('Vancouver, BC'), []);
});
