import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  canApprove,
  coverageSummary,
  draftPlaybook,
  findBooking,
  GUARANTEE,
  guaranteeState,
  shortlistDueBy,
  findCompanySize,
  findEmployment,
  findWebsite,
  JOB_DUTIES,
  listItems,
  SAMPLE_ANSWERS,
  SETUP_QUESTIONS,
  splitAnswers,
} from '../src/lib/agents/hire.ts';

const ready = { calendarConnected: true, vaultSize: 48_000 };
const value = (p: ReturnType<typeof draftPlaybook>, label: string) =>
  p.targets.find((t) => t.label === label)?.value;

test('answers split on numbers or lines', () => {
  assert.deepEqual(splitAnswers('1. a b 2) c 3. d'), ['a b', 'c', 'd']);
  assert.deepEqual(splitAnswers('a\nb\nc\nmore'), ['a', 'b', 'c more']);
  assert.deepEqual(splitAnswers('1. only one 3. three'), ['only one', '', 'three']);
  assert.deepEqual(splitAnswers(''), ['', '', '']);
});

test('lists, websites, sizes, booking and employment are read without guessing', () => {
  assert.deepEqual(listItems('Java, QA and data; ops.'), ['Java', 'QA', 'data', 'ops']);
  assert.equal(findWebsite('we are pragra.io.'), 'https://pragra.io');
  assert.equal(findWebsite('https://x.ca/about'), 'https://x.ca/about');
  assert.equal(findWebsite('no site'), undefined);
  assert.equal(findCompanySize('at 50-500 person firms'), '50 to 500 staff');
  assert.equal(findCompanySize('big ones'), undefined);
  assert.deepEqual(findBooking('use my connected calendar'), { kind: 'calendar' });
  assert.deepEqual(findBooking('calendly.com/sam/30'), {
    kind: 'link',
    link: 'https://calendly.com/sam/30',
  });
  assert.deepEqual(findBooking("No calendar yet, please don't connect one"), { kind: 'ask' });
  assert.deepEqual(findBooking(''), { kind: 'unknown' });
  assert.equal(findEmployment('contract and permanent'), 'both');
  assert.equal(findEmployment('perm only'), 'permanent');
  assert.equal(findEmployment('anything'), 'unknown');
});

test('the AI Recruiter sample becomes a full draft with nothing missing', () => {
  const p = draftPlaybook('ai-recruiter', SAMPLE_ANSWERS['ai-recruiter'], ready);
  assert.equal(p.status, 'draft');
  assert.equal(p.profile.name, 'Riley');
  assert.equal(value(p, 'Roles'), 'Java developers, data engineers, QA analysts');
  assert.equal(value(p, 'Seniority'), 'mid to senior');
  assert.equal(value(p, 'Employment'), 'Contract and permanent');
  assert.equal(value(p, 'Locations'), 'Toronto, Ottawa, remote in Canada');
  assert.equal(value(p, 'Client industries'), 'banks, insurance, healthcare');
  assert.equal(value(p, 'Interviews'), 'Offers times from your connected calendar');
  assert.deepEqual(p.missing, []);
  assert.ok(canApprove(p));
  assert.ok(p.rules.some((r) => r.startsWith('Never rejects or advances')));
});

test('the AI BD Rep sample reads website, titles, size, industries and place', () => {
  const p = draftPlaybook('ai-bd-rep', SAMPLE_ANSWERS['ai-bd-rep'], ready);
  assert.equal(p.profile.name, 'Jordan');
  assert.equal(value(p, 'Website'), 'https://example-staffing.ca');
  assert.equal(value(p, 'Job titles'), 'IT directors, HR managers');
  assert.equal(value(p, 'Company size'), '200 to 2,000 staff');
  assert.equal(value(p, 'Industries'), 'banks, insurers, hospitals');
  assert.equal(value(p, 'Locations'), 'Ontario');
  assert.deepEqual(p.missing, []);
  assert.ok(p.rules.some((r) => /never guesses a contact/.test(r)));
});

test('gaps become missing items, and answer gaps block approval', () => {
  const p = draftPlaybook('ai-bd-rep', '2. nobody in particular', ready);
  const items = p.missing.map((m) => m.item);
  assert.ok(items.includes("Your firm's website"));
  assert.ok(items.includes('How to book'));
  assert.equal(canApprove(p), false);
});

test('setup gaps outside the answers are links, and do not block approval', () => {
  const p = draftPlaybook('ai-recruiter', SAMPLE_ANSWERS['ai-recruiter'], {
    calendarConnected: false,
    vaultSize: 0,
  });
  assert.deepEqual(
    p.missing.map((m) => [m.item, m.href]),
    [
      ['Your resume archive', '/recruiter/import'],
      ['Calendar connection', '/recruiter/settings'],
    ],
  );
  assert.ok(canApprove(p));
});

test('a chosen name is kept', () => {
  assert.equal(
    draftPlaybook('ai-recruiter', SAMPLE_ANSWERS['ai-recruiter'], ready, 'Ava').profile.name,
    'Ava',
  );
});

test('both employees ask three questions and list every duty once', () => {
  for (const id of ['ai-recruiter', 'ai-bd-rep'] as const) {
    assert.equal(SETUP_QUESTIONS[id].length, 3);
    const duties = JOB_DUTIES[id].map((d) => d.duty);
    assert.equal(new Set(duties).size, duties.length);
    const s = coverageSummary(id);
    assert.equal(s.does + s.drafts + s.notYet, s.total);
  }
  assert.deepEqual(coverageSummary('ai-recruiter'), { does: 4, drafts: 7, notYet: 3, total: 14 });
});

test('the shortlist is due one business day after the order opens', () => {
  const tz = 'America/Toronto';
  // Wednesday 3 PM Toronto -> Thursday 3 PM.
  assert.equal(shortlistDueBy('2026-12-16T20:00:00Z', tz), '2026-12-17T20:00:00.000Z');
  // Friday 3 PM -> Monday 3 PM.
  assert.equal(shortlistDueBy('2026-12-18T20:00:00Z', tz), '2026-12-21T20:00:00.000Z');
  // Saturday morning -> Monday morning.
  assert.equal(shortlistDueBy('2026-12-19T15:00:00Z', tz), '2026-12-21T15:00:00.000Z');
});

test('the guarantee is met, missed or still pending', () => {
  const tz = 'America/Toronto';
  const order = { openedAt: '2026-12-18T20:00:00Z' };
  assert.equal(
    guaranteeState({ ...order, firstShortlistAt: '2026-12-21T19:00:00Z' }, tz, new Date()),
    'met',
  );
  assert.equal(
    guaranteeState({ ...order, firstShortlistAt: '2026-12-21T21:00:00Z' }, tz, new Date()),
    'missed',
  );
  assert.equal(guaranteeState(order, tz, new Date('2026-12-20T12:00:00Z')), 'pending');
  assert.equal(guaranteeState(order, tz, new Date('2026-12-22T12:00:00Z')), 'missed');
  assert.match(GUARANTEE, /one business day/);
});

test('the goal reads as a sentence with or without roles', () => {
  assert.equal(
    draftPlaybook('ai-recruiter', SAMPLE_ANSWERS['ai-recruiter'], ready).profile.goal,
    'Fill your open orders for Java developers, data engineers, QA analysts, starting with people already in your vault',
  );
  assert.equal(
    draftPlaybook('ai-recruiter', '2. Toronto 3. ask me', ready).profile.goal,
    'Fill your open orders, starting with people already in your vault',
  );
});
