import assert from 'node:assert/strict';
import { test } from 'node:test';

import { byWaiting, daysAgo, employmentLabel, jobStats, openFor } from '../src/lib/jobs/summary.ts';

const now = new Date('2026-12-17T12:00:00Z');

test('jobStats counts waiting, in progress and the newest activity', () => {
  const s = jobStats([
    { status: 'APPLIED', appliedAt: '2026-12-10T00:00:00Z' },
    { status: 'APPLIED', appliedAt: '2026-12-11T00:00:00Z', updatedAt: '2026-12-15T09:00:00Z' },
    { status: 'SHORTLISTED', appliedAt: '2026-12-01T00:00:00Z' },
    { status: 'REJECTED', appliedAt: '2026-12-02T00:00:00Z' },
  ]);
  assert.deepEqual(s, {
    total: 4,
    needsReview: 2,
    inProgress: 3,
    lastActivity: '2026-12-15T09:00:00.000Z',
  });
  assert.equal(jobStats([]).lastActivity, null);
});

test('daysAgo and openFor read as words', () => {
  assert.equal(daysAgo('2026-12-17T08:00:00Z', now), 'today');
  assert.equal(daysAgo('2026-12-16T08:00:00Z', now), 'yesterday');
  assert.equal(daysAgo('2026-12-10T08:00:00Z', now), '7 days ago');
  assert.equal(daysAgo('2026-10-01T08:00:00Z', now), '11 weeks ago');
  assert.equal(daysAgo(null, now), '–');
  assert.equal(openFor('2026-12-16T00:00:00Z', now), '1 day');
  assert.equal(openFor(undefined, now), '–');
  assert.equal(openFor('2026-12-17T01:00:00Z', now), 'since today');
});

test('employmentLabel and byWaiting', () => {
  assert.equal(employmentLabel('FULL_TIME'), 'Full time');
  assert.equal(employmentLabel(null), null);
  const rows = [
    { title: 'B', w: 0 },
    { title: 'A', w: 0 },
    { title: 'C', w: 5 },
  ];
  assert.deepEqual(
    byWaiting(rows, (r) => r.w).map((r) => r.title),
    ['C', 'A', 'B'],
  );
});
