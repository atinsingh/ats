import assert from 'node:assert/strict';
import { test } from 'node:test';

import { contactEmail } from '../src/lib/shortlists/shortlists.ts';
import { mailLink } from '../src/lib/mail-link.ts';
import { toCents } from '../src/lib/jobs/money.ts';
import { shortlistGroups } from '../src/lib/shortlists/shortlists.ts';
import {
  candidateHref,
  repliesWaiting,
  replyStep,
  sortSubmittals,
  type Submittal,
} from '../src/lib/submittals/submittals.ts';

const row = (over: Partial<Submittal>): Submittal => ({
  id: 's1',
  candidate: 'Sample Person',
  job: 'Nurse',
  client: 'Acme',
  channel: 'Direct',
  status: 'interview',
  latest: '',
  owner: 'You',
  candidateId: 'c1',
  applicationId: 'a1',
  stage: 'SHORTLISTED',
  ...over,
});

test('an answer needs you until the stage reflects it', () => {
  assert.equal(replyStep(row({}))?.to, 'INTERVIEW_SCHEDULED');
  assert.match(replyStep(row({ bookedAt: '2026-12-23T16:00:00Z' }))!.text, /is booked/);
  assert.equal(replyStep(row({ stage: 'INTERVIEW_SCHEDULED' })), null);
  assert.equal(replyStep(row({ status: 'offer', stage: 'INTERVIEWED' }))?.to, 'OFFERED');
  assert.equal(replyStep(row({ status: 'offer', stage: 'HIRED' })), null);
  assert.equal(replyStep(row({ status: 'client-passed' }))?.to, 'REJECTED');
  assert.equal(replyStep(row({ status: 'client-passed', stage: 'WITHDRAWN' })), null);
  assert.equal(replyStep(row({ status: 'client-reviewing' })), null);
});

test('a stage that could not be read still shows the answer; a sample row does not', () => {
  assert.ok(replyStep(row({ stage: 'UNKNOWN' })));
  assert.equal(replyStep(row({ stage: undefined })), null);
  assert.equal(candidateHref(row({ candidateId: undefined })), undefined);
});

test('a question on the shortlist link needs an answer until one is recorded', () => {
  const asked = { status: 'client-reviewing' as const, stage: undefined };
  const q = row({ ...asked, latest: 'Needs more info (via shortlist link, Dana): What rate?' });
  assert.deepEqual(repliesWaiting([q]), [q]);
  assert.equal(replyStep(row({ ...asked, latest: "You answered the client's question" })), null);
});

test('the written email keeps its line breaks and special characters', () => {
  assert.equal(
    mailLink('A & B', 'Hi\nhttps://x.test/?a=1'),
    'mailto:?subject=A%20%26%20B&body=Hi%0D%0Ahttps%3A%2F%2Fx.test%2F%3Fa%3D1',
  );
});

test('the email is addressed only when one saved contact has that name', () => {
  const g = {
    key: 'k',
    jobId: 'j',
    clientId: 'c',
    jobTitle: 'J',
    clientName: 'C',
    people: [],
    contacts: [
      { name: 'Dana Whitfield', email: 'dana@client.example' },
      { name: 'Sam Lee', email: 'sam1@client.example' },
      { name: 'Sam Lee', email: 'sam2@client.example' },
    ],
  };
  assert.equal(contactEmail(g, ' dana whitfield '), 'dana@client.example');
  assert.equal(contactEmail(g, 'Sam Lee'), undefined);
  assert.equal(contactEmail(g, 'Someone Else'), undefined);
  assert.equal(
    mailLink('Hi', 'x', 'a?bcc=b@x.test'),
    'mailto:a%3Fbcc%3Db%40x.test?subject=Hi&body=x',
  );
});

test('a pass is settled while another client still has the person', () => {
  const passed = row({ id: 'p', status: 'client-passed' });
  assert.deepEqual(repliesWaiting([passed]), [passed]);
  assert.deepEqual(repliesWaiting([passed, row({ id: 'o', status: 'client-reviewing' })]), []);
});

test('someone the client wants comes before a newer pass', () => {
  const pass = row({
    id: 'p',
    applicationId: 'a2',
    status: 'client-passed',
    lastClientActivityAt: '2026-12-19',
  });
  const want = row({ id: 'w', lastClientActivityAt: '2026-12-18' });
  assert.deepEqual(
    repliesWaiting([pass, want]).map((s) => s.id),
    ['w', 'p'],
  );
});

test('answers sort above your own approvals', () => {
  const approval = row({ id: 'w', status: 'awaiting-approval', applicationId: 'a2' });
  const sorted = sortSubmittals([approval, row({})], new Date('2026-12-19T12:00:00Z'));
  assert.deepEqual(
    sorted.map((s) => s.id),
    ['s1', 'w'],
  );
});

test('amounts are typed in dollars and a typo is refused, not dropped', () => {
  assert.equal(toCents('$120,000'), 12_000_000);
  assert.equal(toCents('95.10'), 9510);
  assert.equal(toCents(undefined), undefined);
  assert.throws(() => toCents('120k'), /not an amount/);
});

test('the summary box starts with the agreed rate', () => {
  const names = {
    candidates: new Map([['p1', 'Ann']]),
    jobs: new Map<string, string>(),
    clients: new Map<string, string>(),
  };
  const rec = { candidateProfileId: 'p1', jobId: 'j', clientId: 'c', status: 'CLIENT_REVIEWING' };
  const [g] = shortlistGroups([{ id: 'x', ...rec, billRate: 48 }], names);
  assert.equal(g!.people[0]!.summary, 'Rate: $48/hr.');
  assert.equal(shortlistGroups([{ id: 'x', ...rec }], names)[0]!.people[0]!.summary, '');
});
