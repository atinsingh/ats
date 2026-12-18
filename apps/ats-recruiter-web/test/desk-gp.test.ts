import assert from 'node:assert/strict';
import { test } from 'node:test';

import { formatMoney, recruiterGp } from '../src/lib/reports/desk-gp.ts';

const today = '2026-12-04';
const names = new Map([['u1', 'Priya'], ['u2', 'Marc']]);

test('weekly gross profit counts only people on assignment today', () => {
  const rows = recruiterGp(
    [
      { ownerUserId: 'u1', startDate: '2026-10-01', endDate: '2027-03-01', billRate: 80, payRate: 60 },
      { ownerUserId: 'u1', startDate: '2026-12-10', endDate: '2027-06-01', billRate: 90, payRate: 70 },
      { ownerUserId: 'u2', startDate: '2025-01-01', endDate: '2026-11-30', billRate: 100, payRate: 50 },
      { ownerUserId: 'u2', startDate: '2026-01-01', endDate: '2026-12-04', billRate: 70, payRate: 55 },
    ],
    [
      { ownerUserId: 'u1', createdAt: '2026-11-20T10:00:00Z' },
      { ownerUserId: 'u1', createdAt: '2026-08-01T10:00:00Z' },
      { ownerUserId: null, createdAt: '2026-12-01T10:00:00Z' },
    ],
    names,
    today,
  );
  assert.deepEqual(
    rows.map((r) => [r.name, r.onAssignment, r.weeklyGp, r.starts, r.submittals]),
    [
      ['Priya', 1, 800, 1, 1],
      ['Marc', 1, 600, 0, 0],
      ['No owner set', 0, 0, 0, 1],
    ],
  );
});

test('starts in the last 90 days and unknown names', () => {
  const rows = recruiterGp(
    [{ ownerUserId: 'u9', startDate: '2026-11-01', endDate: '2027-01-01', billRate: 50, payRate: 40 }],
    [],
    names,
    today,
  );
  assert.equal(rows[0]!.name, 'Teammate');
  assert.equal(rows[0]!.starts, 1);
});

test('people with nothing in the window are left out', () => {
  assert.deepEqual(recruiterGp([], [{ ownerUserId: 'u1', createdAt: '2025-01-01' }], names, today), []);
});

test('money', () => {
  assert.equal(formatMoney(1234.5), '$1,235');
});
