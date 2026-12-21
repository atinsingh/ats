import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  canHandOver,
  dueText,
  isLate,
  quickDates,
  stepProblem,
  workdayIn,
} from '../src/lib/steps/steps.ts';

test('quick dates never land on a weekend', () => {
  // Wednesday December 16, 2026.
  assert.deepEqual(quickDates('2026-12-16'), [
    { label: 'Tomorrow', day: '2026-12-17' },
    { label: 'In 3 days', day: '2026-12-21' },
    { label: 'Next week', day: '2026-12-23' },
  ]);
  // From a Friday, tomorrow is Monday and says so, and three days on is the same Monday.
  assert.deepEqual(quickDates('2026-12-18'), [
    { label: 'Monday', day: '2026-12-21' },
    { label: 'Next week', day: '2026-12-25' },
  ]);
  assert.equal(workdayIn('2026-12-31', 1), '2027-01-01');
});

test('dates read as people say them', () => {
  assert.equal(dueText('2026-12-15', '2026-12-16'), '1 day late');
  assert.equal(dueText('2026-12-10', '2026-12-16'), '6 days late');
  assert.equal(dueText('2026-12-16', '2026-12-16'), 'Today');
  assert.equal(dueText('2026-12-17', '2026-12-16'), 'Tomorrow');
  assert.equal(dueText('2027-01-08', '2026-12-16'), 'Fri, Jan 8');
  assert.equal(isLate('2026-12-16', '2026-12-16'), false);
});

test('a step needs words and a date that has not passed', () => {
  assert.match(stepProblem(' ', '2026-12-17', '2026-12-16')!, /what happens next/);
  assert.match(stepProblem('Call', '', '2026-12-16')!, /Choose a date/);
  assert.match(stepProblem('Call', '2026-12-15', '2026-12-16')!, /later date/);
  assert.equal(stepProblem('Call', '2026-12-16', '2026-12-16'), null);
});

test('a recruiter hands over only their own steps, an admin anyone’s', () => {
  const holders = [
    { userId: 'me', name: 'Riley', openSteps: 2 },
    { userId: 'left', name: 'A former colleague', openSteps: 5 },
  ];
  assert.deepEqual(
    canHandOver(holders, 'me', false).map((h) => h.userId),
    ['me'],
  );
  assert.equal(canHandOver(holders, 'me', true).length, 2);
});
