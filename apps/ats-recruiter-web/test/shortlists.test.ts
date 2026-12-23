import assert from 'node:assert/strict';
import { test } from 'node:test';
import { safeZone } from '../src/lib/dates/zone.ts';
import {
  defaultReplyBy,
  linkChaseDue,
  linkState,
  reminderMail,
  replyByInstant,
  replyDay,
  replyDayWithZone,
  shortlistGroups,
  shortlistUrl,
  type LinkSummary,
} from '../src/lib/shortlists/shortlists.ts';

const names = {
  candidates: new Map([
    ['p1', 'Priya S.'],
    ['p2', 'Sam L.'],
  ]),
  jobs: new Map([['j1', 'Java developer']]),
  clients: new Map([['c1', 'Harbourline']]),
};

test('people with the client are grouped by order and client; others are left out', () => {
  const groups = shortlistGroups(
    [
      {
        id: 's1',
        candidateProfileId: 'p1',
        jobId: 'j1',
        clientId: 'c1',
        status: 'CLIENT_REVIEWING',
      },
      { id: 's2', candidateProfileId: 'p2', jobId: 'j1', clientId: 'c1', status: 'INTERVIEW' },
      {
        id: 's3',
        candidateProfileId: 'p2',
        jobId: 'j1',
        clientId: 'c1',
        status: 'AWAITING_APPROVAL',
      },
      {
        id: 's4',
        candidateProfileId: 'gone',
        jobId: 'j1',
        clientId: 'c1',
        status: 'CLIENT_REVIEWING',
      },
      {
        id: 's5',
        candidateProfileId: 'p1',
        jobId: 'j1',
        clientId: null,
        status: 'CLIENT_REVIEWING',
      },
    ],
    names,
  );
  assert.equal(groups.length, 1);
  assert.equal(groups[0]!.clientName, 'Harbourline');
  assert.deepEqual(
    groups[0]!.people.map((p) => p.submittalId),
    ['s1', 's2'],
  );
});

test('the link points at the portal', () => {
  assert.equal(
    shortlistUrl('https://jobs.example.test/', 'abc'),
    'https://jobs.example.test/shortlist/abc',
  );
});

const base: LinkSummary = {
  id: 'l',
  jobId: 'j',
  clientId: 'c',
  contactName: 'Dana Carter',
  createdAt: '2026-12-21T15:00:00Z',
  expiresAt: '2027-01-04T15:00:00Z',
  open: true,
  firstViewedAt: null,
  lastResponseAt: null,
  people: 3,
  waiting: 2,
  quiet: false,
  replyBy: '2026-12-24T04:59:59Z',
  replyByZone: 'America/Toronto',
  lastRemindedAt: null,
  nameDisplay: 'FULL',
  waitingNames: ['Priya S.', 'Sam L.'],
  waitingSubmittalIds: ['s1', 's2'],
};

test('a quiet client is called out by the reply-by date, with who to chase', () => {
  assert.deepEqual(linkState({ ...base, quiet: true }), {
    text: 'Not opened, and the answer was due Wednesday 23 December. Chase Dana Carter.',
    tone: 'warning',
  });
  assert.equal(
    linkState({ ...base, quiet: true, firstViewedAt: 'x' }).text,
    'Opened, no answer by Wednesday 23 December: 2 still waiting. Chase Dana Carter.',
  );
  assert.match(
    linkState({ ...base, quiet: true, lastRemindedAt: '2026-12-24T10:00:00Z' }).text,
    /Reminded Thursday 24 December\.$/,
  );
  assert.equal(linkState(base).text, 'Sent, not opened yet. Reply by Wednesday 23 December');
  assert.equal(linkState({ ...base, waiting: 0 }).text, 'All answered');
  assert.equal(linkState({ ...base, open: false }).text, 'Closed');
});

test('the reminder names who is still waiting and the date, and needs no link', () => {
  const mail = reminderMail(base, 'Java developer');
  assert.equal(mail.subject, 'Reminder: Java developer shortlist');
  assert.match(mail.body, /^Hi Dana,/);
  assert.match(mail.body, /Priya S\. and Sam L\. are still waiting for your answer/);
  assert.match(mail.body, /sent you on Monday 21 December/);
  assert.match(mail.body, /reply by end of Wednesday 23 December \(EST\)/);
  assert.match(mail.body, /link in my earlier email/);
  assert.doesNotMatch(mail.body, /\/shortlist\//);
  const one = reminderMail({ ...base, waiting: 1, waitingNames: ['D. C.'] }, 'Java developer');
  assert.match(one.body, /D\. C\. is still waiting/);
});

test('the reply-by day reads in the zone it was chosen in, with the zone named', () => {
  // 23:59 in Toronto is already the next day in UTC.
  assert.equal(replyDay('2026-12-24T04:59:59Z', 'America/Toronto'), 'Wednesday 23 December');
  assert.equal(
    replyDayWithZone('2026-12-24T04:59:59Z', 'America/Toronto'),
    'end of Wednesday 23 December (EST)',
  );
  assert.equal(
    replyDayWithZone('2026-12-23T23:59:59Z', null),
    'end of Wednesday 23 December (UTC)',
  );
});

test('a time zone this browser cannot read falls back to UTC instead of breaking the page', () => {
  assert.equal(safeZone('UTC+05:00'), 'UTC');
  assert.equal(safeZone('Mars/Olympus'), 'UTC');
  assert.equal(safeZone(null), 'UTC');
  assert.equal(safeZone('America/Toronto'), 'America/Toronto');
  assert.equal(
    replyDayWithZone('2026-12-23T23:59:59Z', 'Not/AZone'),
    'end of Wednesday 23 December (UTC)',
  );
  assert.equal(linkState({ ...base, replyByZone: 'Mars/Olympus' }).tone, 'muted');
  assert.equal(
    reminderMail({ ...base, replyByZone: 'Mars/Olympus' }, 'Java developer').subject,
    'Reminder: Java developer shortlist',
  );
});

test('the default reply-by is two weekdays out, and a chosen day runs to its end', () => {
  assert.equal(defaultReplyBy(new Date('2026-12-21T10:00:00Z')), '2026-12-23');
  assert.equal(defaultReplyBy(new Date('2026-12-24T10:00:00Z')), '2026-12-28');
  assert.equal(defaultReplyBy(new Date('2026-12-26T10:00:00Z')), '2026-12-29');
  assert.equal(replyByInstant('2026-12-23', 'UTC'), '2026-12-23T23:59:00.000Z');
  // The end of the day where the recruiter is, not in UTC.
  assert.equal(replyByInstant('2026-12-23', 'America/Toronto'), '2026-12-24T04:59:00.000Z');
  assert.equal(replyByInstant('nonsense', 'UTC'), undefined);
});

test('no chase or reminder on a link while a reply or decision is waiting', () => {
  assert.equal(linkChaseDue({ ...base, quiet: true }), true);
  const held = { ...base, quiet: true, replyWaiting: true };
  assert.equal(linkChaseDue(held), false);
  assert.equal(linkState(held).tone, 'muted');
  assert.doesNotMatch(linkState(held).text, /Chase/);
  assert.match(linkState(held).text, /waiting on you/);
  assert.equal(linkChaseDue({ ...base, quiet: true, open: false }), false);
  assert.equal(linkState({ ...held, open: false }).text, 'Closed');
});
