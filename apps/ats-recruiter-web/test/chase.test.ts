import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  canChase,
  parseWaiting,
  waitingCount,
  waitingLine,
  withWaiting,
} from '../src/lib/submittals/chase.ts';
import { nextAction, representativeDesk, type DeskOrder } from '../src/lib/desk/desk.ts';
import {
  chasesDue,
  followUpDue,
  submittalStats,
  type Submittal,
} from '../src/lib/submittals/submittals.ts';

const quiet: Submittal = {
  id: 's1',
  candidate: 'Sample Candidate',
  job: 'QA Lead',
  client: 'Contoso',
  channel: 'direct',
  status: 'client-reviewing',
  latest: 'Submitted',
  owner: 'You',
  submittedAt: '2026-11-20T15:00:00Z',
};
const late = new Date('2026-11-30T12:00:00Z');

test('canChase holds on a waiting reply, a recorded decision or a count of either', () => {
  assert.equal(canChase({}), true);
  assert.equal(canChase({ replyWaiting: false, repliesWaiting: 0 }), true);
  assert.equal(canChase({ replyWaiting: true }), false);
  assert.equal(canChase({ repliesWaiting: 2 }), false);
  assert.equal(canChase({ repliesWaiting: null }), true);
});

test('AI Recruiter chases: none for a submittal the mail service holds', () => {
  assert.deepEqual(
    chasesDue([quiet], late).map((s) => s.id),
    ['s1'],
  );
  const held = withWaiting([quiet], { repliesWaiting: 1, submittalIds: ['s1'] });
  assert.equal(held[0]!.replyWaiting, true);
  assert.deepEqual(chasesDue(held, late), []);
  // An open question is answered, not chased.
  assert.deepEqual(chasesDue([{ ...quiet, latest: 'Needs more info: rate?' }], late), []);
});

test('Today and the Submittals list: no follow-up for a held submittal', () => {
  const held = { ...quiet, replyWaiting: true };
  assert.equal(followUpDue(held, late), false);
  assert.equal(submittalStats([held, quiet], late).followUpsDue, 1);
});

test('My desk: no chase while an order has replies waiting', () => {
  const now = new Date('2026-12-23T15:00:00Z');
  const o: DeskOrder = { ...representativeDesk(now)[0]!, lastClientActivityAt: null };
  assert.match(nextAction(o, now, 'America/Toronto').label, /^Chase/);
  assert.doesNotMatch(
    nextAction({ ...o, repliesWaiting: 3 }, now, 'America/Toronto').label,
    /^Chase/,
  );
});

test('withWaiting marks held rows and never clears a hold', () => {
  const rows = [quiet, { ...quiet, id: 's2', replyWaiting: true }];
  assert.deepEqual(withWaiting(rows, null), rows);
  const out = withWaiting(rows, { repliesWaiting: 0, submittalIds: [] });
  assert.equal(out[1]!.replyWaiting, true);
  assert.equal(
    withWaiting(rows, { repliesWaiting: 1, submittalIds: ['s1'] })[0]!.replyWaiting,
    true,
  );
});

test('waiting count: live when the service answers, else the page sample, else unknown', () => {
  assert.deepEqual(waitingCount({ repliesWaiting: 4, submittalIds: [] }, 1), {
    count: 4,
    live: true,
  });
  assert.deepEqual(waitingCount(null, 1), { count: 1, live: false });
  assert.deepEqual(waitingCount(null), { count: null, live: false });
  assert.deepEqual(waitingCount({ repliesWaiting: -2, submittalIds: [] }), {
    count: 0,
    live: true,
  });
  assert.equal(waitingLine(null), null);
  assert.equal(waitingLine(0), null);
  assert.equal(waitingLine(1)!.title, '1 client reply to confirm');
  assert.equal(waitingLine(3)!.href, '/recruiter/submittals/replies');
});

test('parseWaiting accepts only a well-formed answer', () => {
  assert.deepEqual(parseWaiting({ repliesWaiting: 2, submittalIds: ['a', 5, 'b'] }), {
    repliesWaiting: 2,
    submittalIds: ['a', 'b'],
    failedSends: 0,
  });
  assert.deepEqual(parseWaiting({ repliesWaiting: 0 }), {
    repliesWaiting: 0,
    submittalIds: [],
    failedSends: 0,
  });
  assert.equal(parseWaiting(null), null);
  assert.equal(parseWaiting({ repliesWaiting: '2' }), null);
  assert.equal(parseWaiting({ repliesWaiting: Number.NaN }), null);
});
