import assert from 'node:assert/strict';
import { test } from 'node:test';

import { weeklyUpdate, type WeeklyJob, type WeeklySubmittal } from '../src/lib/updates/weekly.ts';

// A Friday.
const now = new Date('2026-12-18T15:00:00Z');
const job = (id: string, over: Partial<WeeklyJob> = {}): WeeklyJob => ({
  id,
  title: `Order ${id}`,
  status: 'PUBLISHED',
  organizationId: 'c1',
  ...over,
});
const row = (person: string, over: Partial<WeeklySubmittal> = {}): WeeklySubmittal => ({
  jobId: 'a',
  clientId: 'c1',
  candidateProfileId: person,
  status: 'CLIENT_REVIEWING',
  submittedAt: '2026-12-17T10:00:00Z',
  lastClientActivityAt: null,
  createdAt: '2026-12-17T09:00:00Z',
  passReason: null,
  ...over,
});
const names = new Map(['ann', 'bob', 'cy', 'dee'].map((n) => [n, n.toUpperCase()]));
const draft = (submittals: WeeklySubmittal[], jobs = [job('a')]) =>
  weeklyUpdate({
    clientId: 'c1',
    contact: 'Dana Whitfield',
    jobs,
    submittals,
    names,
    now,
    nameDisplay: 'FULL',
  });

test('says who was sent, who moves forward and who they passed on and why', () => {
  const { body, subject } = draft([
    row('ann'),
    row('bob', { status: 'INTERVIEW', submittedAt: '2026-12-01T10:00:00Z' }),
    row('cy', {
      status: 'CLIENT_PASSED',
      passReason: 'PAY',
      submittedAt: '2026-12-01T10:00:00Z',
      lastClientActivityAt: '2026-12-16T10:00:00Z',
    }),
  ])!;
  assert.equal(subject, 'This week on your order');
  assert.match(body, /^Hi Dana,/);
  assert.match(body, /Sent to you this week: ANN\./);
  assert.match(body, /Moving forward: BOB\./);
  assert.match(body, /You passed on CY because of pay\./);
  assert.doesNotMatch(body, /Waiting for your answer/);
});

test('asks once about silent people and passes without a reason', () => {
  const old = { submittedAt: '2026-12-08T10:00:00Z' };
  const unsaid = {
    ...old,
    status: 'CLIENT_PASSED' as const,
    lastClientActivityAt: '2026-12-16T10:00:00Z',
  };
  const { body } = draft([
    row('ann', old),
    row('bob', { ...unsaid, passReason: 'NOT_SAID' }),
    row('cy', unsaid),
  ])!;
  assert.match(body, /Waiting for your answer since Dec 8: ANN\./);
  assert.match(body, /You passed on BOB and CY\. What was missing\?/);
  assert.equal(body.match(/What was missing/g)!.length, 1);
  assert.match(body, /Nobody new this week/);
});

test('never shows other clients, or anyone the firm has not sent', () => {
  const { body } = draft(
    [
      row('ann', { status: 'AWAITING_APPROVAL', submittedAt: null }),
      row('bob', { clientId: 'c2' }),
      row('cy', { jobId: 'z', clientId: 'c2' }),
      row('dee', { status: 'WITHDRAWN' }),
    ],
    [job('a'), job('z', { organizationId: 'c2', title: 'Secret order' })],
  )!;
  assert.doesNotMatch(body, /ANN|BOB|CY|DEE|Secret/);
});

test('an order with no client set still counts for the client people were sent to', () => {
  const { body } = draft(
    [row('ann'), row('bob', { jobId: 'b' })],
    [job('a'), job('b', { organizationId: null })],
  )!;
  assert.match(body, /Order b\n- Sent to you this week: BOB\./);
  // On its own order, someone sent elsewhere is not "new for you" and is not named.
  assert.match(draft([row('ann', { clientId: 'c2' })])!.body, /Order a\n- Nobody new this week/);
});

test('nothing open and nothing recent means no draft, and an unread name is not invented', () => {
  assert.equal(draft([], [job('a', { status: 'CLOSED' })]), null);
  assert.equal(draft([], []), null);
  assert.match(draft([row('ann'), row('ghost')])!.body, /ANN and 1 more\./);
  assert.match(draft([row('ghost')])!.body, /this week: 1 person\./);
});

test('an initials-only client reads initials for people still under review, full names once they interview', () => {
  // IATS-271
  const people = new Map([
    ['ann', 'Ann Lee'],
    ['bob', 'Bob Stone'],
    ['cy', 'Cy Park'],
  ]);
  const rows = [
    row('ann'),
    row('bob', { status: 'INTERVIEW', submittedAt: '2026-12-01T10:00:00Z' }),
    row('cy', {
      status: 'CLIENT_PASSED',
      submittedAt: '2026-12-01T10:00:00Z',
      lastClientActivityAt: '2026-12-16T10:00:00Z',
    }),
  ];
  const make = (nameDisplay: 'FULL' | 'INITIALS' | null | undefined) =>
    weeklyUpdate({
      clientId: 'c1',
      contact: 'Dana',
      jobs: [job('a')],
      submittals: rows,
      names: people,
      now,
      nameDisplay,
    })!.body;
  const body = make('INITIALS');
  assert.doesNotMatch(body, /Ann Lee|Cy Park/);
  assert.match(body, /Sent to you this week: A\. L\./);
  assert.match(body, /You passed on C\. P\./);
  // The client already knows the people they asked to interview.
  assert.match(body, /Moving forward: Bob Stone/);
  // Not known or not loaded: initials, never full names.
  assert.doesNotMatch(make(undefined), /Ann Lee/);
  assert.doesNotMatch(make(null), /Ann Lee/);
  assert.match(make('FULL'), /Ann Lee/);
});
