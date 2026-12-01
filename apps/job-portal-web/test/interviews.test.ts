import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cleanGuestScorecard,
  guestScoreProblem,
  isLinkToken,
  linkFailureMessage,
  safeTimeZone,
  slotsByDay,
} from '../src/lib/interviews/interviews.ts';

test('only base64url link tokens reach the backend', () => {
  assert.equal(isLinkToken('Qk1pY2hhZWwtdG9rZW4tMzItYnl0ZXMtYmFzZTY0dXJs'), true);
  assert.equal(isLinkToken('short'), false);
  assert.equal(isLinkToken('../internal/v1/interview-bookings/lookup/aaaaaaaaaaaa'), false);
  assert.equal(isLinkToken(null), false);
});

test('unknown time zones are dropped', () => {
  assert.equal(safeTimeZone('America/Vancouver'), 'America/Vancouver');
  assert.equal(safeTimeZone('Mars/Olympus'), null);
  assert.equal(safeTimeZone(''), null);
});

test('offered times group by day in the viewer zone, soonest first', () => {
  const days = slotsByDay(
    ['2026-12-04T15:00:00Z', '2026-12-03T19:30:00Z', '2026-12-03T15:00:00Z', 'nonsense'],
    'America/Toronto',
  );
  assert.equal(days.length, 2);
  assert.equal(days[0]!.times.length, 2);
  assert.equal(days[0]!.times[0]!.iso, '2026-12-03T15:00:00Z');
  assert.match(days[0]!.times[0]!.label, /10:00/);
  // The same instant is a different day in Tokyo.
  assert.match(slotsByDay(['2026-12-03T19:30:00Z'], 'Asia/Tokyo')[0]!.day, /4/);
});

test('a client score needs evidence, and at least one area must be scored', () => {
  const names = new Map([['java', 'Java']]);
  assert.match(guestScoreProblem([{ area: 'java', score: null, note: '' }], names)!, /at least one/);
  assert.match(guestScoreProblem([{ area: 'java', score: 3, note: ' ' }], names)!, /Java/);
  assert.match(guestScoreProblem([{ area: 'java', score: 5, note: 'x' }], names)!, /1 to 4/);
  assert.equal(guestScoreProblem([{ area: 'java', score: 3, note: 'Fixed a real outage' }], names), null);
});

test('the forwarded scorecard keeps only known fields', () => {
  const body = cleanGuestScorecard({
    token: 'x',
    interviewerUserId: 'someone-else',
    guestLinkId: 'other',
    scores: [{ area: 'java', score: 3, note: 'ok', extra: 1 }, 'junk', { area: 7 }],
    recommendation: 'MAYBE',
    summary: '  ',
  });
  assert.deepEqual(body, { scores: [{ area: 'java', score: 3, note: 'ok' }] });
  assert.equal(cleanGuestScorecard({ recommendation: 'HIRE' }).recommendation, 'HIRE');
});

test('failures read as plain words', () => {
  assert.match(linkFailureMessage(404), /not valid/);
  assert.equal(linkFailureMessage(409, 'That time was just taken'), 'That time was just taken');
  assert.match(linkFailureMessage(500), /our side/);
});
