import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildFloor, MAX_FIGURES, type FloorApp } from '../src/lib/home/floor.ts';

const now = new Date('2026-12-19T15:00:00Z');
const app = (id: string, status: string, daysAgo = 0): FloorApp => ({
  id,
  candidateProfileId: `c-${id}`,
  status,
  appliedAt: new Date(now.getTime() - daysAgo * 86_400_000).toISOString(),
});
const jobs = [
  { id: 'a', title: 'Analyst' },
  { id: 'b', title: 'Builder' },
  { id: 'c', title: 'Carer' },
];

test('people stand at their stage, busiest order first, closed applications left out', () => {
  const rows = buildFloor(
    jobs,
    {
      a: [],
      b: [app('1', 'APPLIED'), app('2', 'INTERVIEWED'), app('3', 'REJECTED')],
      c: [app('4', 'OFFERED')],
    },
    new Map([['c-1', 'Sky Demoson']]),
    now,
  );
  assert.deepEqual(
    rows.map((r) => [r.jobId, r.people]),
    [
      ['b', 2],
      ['c', 1],
      ['a', 0],
    ],
  );
  assert.equal(rows[0]!.stages.APPLIED.shown[0]!.name, 'Sky Demoson');
  assert.equal(rows[0]!.stages.INTERVIEW.shown[0]!.name, null);
});

test('state separates waiting, moving and quiet; hired people are never quiet', () => {
  const [row] = buildFloor(
    [jobs[0]!],
    {
      a: [
        app('1', 'APPLIED'),
        app('2', 'SCREENING'),
        app('3', 'SHORTLISTED', 5),
        app('4', 'HIRED', 40),
      ],
    },
    new Map(),
    now,
  );
  assert.equal(row!.stages.APPLIED.shown[0]!.state, 'review');
  assert.equal(row!.stages.SCREENING.shown[0]!.state, 'moving');
  assert.equal(row!.stages.SHORTLISTED.shown[0]!.state, 'quiet');
  assert.equal(row!.stages.HIRED.shown[0]!.state, 'moving');
});

test('a crowded stage is capped with a count, and a failed load is not an empty order', () => {
  const many = Array.from({ length: MAX_FIGURES + 4 }, (_, i) => app(String(i), 'APPLIED'));
  const rows = buildFloor(jobs, { a: many, b: null, c: [] }, new Map(), now);
  assert.equal(rows[0]!.stages.APPLIED.shown.length, MAX_FIGURES);
  assert.equal(rows[0]!.stages.APPLIED.more, 4);
  assert.equal(rows.find((r) => r.jobId === 'b')!.failed, true);
  assert.equal(rows.find((r) => r.jobId === 'c')!.failed, false);
});
