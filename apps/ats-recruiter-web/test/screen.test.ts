import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  buildScript,
  callTimeProblem,
  formatDuration,
  MAX_REQUIREMENT_QUESTIONS,
  protectedGround,
  startProblem,
  summarize,
  type ScreenConsent,
} from '../src/lib/screen/screen.ts';
import { representativeJob, representativeScreens } from '../src/lib/screen/representative.ts';

const job = representativeJob();
const script = () => buildScript(job, 'Northstar Staffing', 'Sam');

test('the call opens by saying it is an AI, recorded, decides nothing, and a person is available', () => {
  const first = script().questions[0]!;
  assert.equal(first.kind, 'disclosure');
  assert.match(first.prompt, /AI assistant for Northstar Staffing/);
  assert.match(first.prompt, /recorded and transcribed/);
  assert.match(first.prompt, /do not decide anything/);
  assert.match(first.prompt, /speak to a person/);
});

test('must-haves come first and the call is capped so it stays short', () => {
  const s = script();
  const reqs = s.questions.filter((q) => q.kind === 'requirement');
  assert.equal(reqs.length, MAX_REQUIREMENT_QUESTIONS);
  assert.deepEqual(
    reqs.slice(0, 3).map((q) => q.requirementId),
    ['java', 'kafka', 'payments'],
  );
  assert.deepEqual(
    s.skipped.map((r) => r.id),
    ['mentoring'],
  );
  assert.ok(s.minutes <= 15, `${s.minutes} minutes`);
  assert.equal(s.questions.at(-1)!.kind, 'close');
});

test('practical questions use the shared pay range and the work country', () => {
  const qs = script().questions;
  assert.match(qs.find((q) => q.fact === 'pay')!.prompt, /\$85 to \$95 an hour/);
  assert.match(qs.find((q) => q.fact === 'work-entitlement')!.prompt, /entitled to work in Canada/);
  const noRange = buildScript({ ...job, payRange: undefined }, 'F', 'Sam').questions;
  assert.equal(noRange.find((q) => q.fact === 'pay')!.prompt, 'What pay are you looking for?');
});

test('questions on protected grounds are refused with the reason', () => {
  assert.equal(protectedGround('Are you married?'), 'family or marital status');
  assert.equal(protectedGround('How old are you?'), 'age');
  assert.equal(
    protectedGround('Where are you from originally?'),
    'place of origin, ethnicity or citizenship',
  );
  assert.equal(protectedGround('Do you have any health conditions?'), 'disability or health');
  assert.equal(
    protectedGround('Have you ever been convicted?'),
    'record of offences (only through a background check, after an offer)',
  );
  assert.equal(protectedGround('Have you used Terraform?'), null);
  const s = buildScript(job, 'F', 'Sam', ['Have you used Terraform?', 'Do you have kids?', '  ']);
  assert.deepEqual(
    s.questions.filter((q) => q.kind === 'custom').map((q) => q.prompt),
    ['Have you used Terraform?'],
  );
  assert.deepEqual(s.refused, [
    { prompt: 'Do you have kids?', ground: 'family or marital status' },
  ]);
});

test('every built-in question passes the protected-grounds check', () => {
  for (const q of script().questions) assert.equal(protectedGround(q.prompt), null, q.prompt);
});

const ok: ScreenConsent = { aiDisclosure: true, recording: true };
const sentAt = '2026-12-16T15:00:00Z';
const now = new Date('2026-12-17T15:00:00Z'); // 10 AM Toronto

test('the screen needs both consents and a live invite before it starts', () => {
  assert.equal(startProblem({ state: 'invited', sentAt, mode: 'browser', consent: ok }, now), null);
  assert.match(startProblem({ state: 'invited', sentAt, mode: 'browser' }, now)!, /talk to an AI/);
  assert.match(
    startProblem(
      { state: 'invited', sentAt, mode: 'browser', consent: { ...ok, recording: false } },
      now,
    )!,
    /recording/,
  );
  assert.match(
    startProblem({ state: 'declined', sentAt, mode: 'browser', consent: ok }, now)!,
    /declined/,
  );
  assert.match(
    startProblem(
      { state: 'invited', sentAt, mode: 'browser', consent: ok },
      new Date('2026-12-22T15:00:01Z'),
    )!,
    /expired/,
  );
});

test('an AI phone call needs the candidate to have asked for it, at their time, in calling hours', () => {
  const phone = (at: string, tz = 'America/Toronto') => ({
    state: 'booked' as const,
    sentAt,
    mode: 'phone' as const,
    consent: { ...ok, phoneCall: { number: '+14165550100', at, timeZone: tz } },
  });
  assert.match(
    startProblem({ state: 'booked', sentAt, mode: 'phone', consent: ok }, now)!,
    /asked for a call/,
  );
  assert.equal(startProblem(phone('2026-12-17T15:10:00Z'), now), null);
  assert.match(startProblem(phone('2026-12-17T16:00:00Z'), now)!, /not the time/);
  // 10 AM in Toronto is 7 AM in Los Angeles. (Not Vancouver: B.C. has moved to permanent UTC-7 in current time zone data.)
  assert.match(
    startProblem(phone('2026-12-17T15:00:00Z', 'America/Los_Angeles'), now)!,
    /calling hours/,
  );
});

test('a requested call time must be in the future and between 8 AM and 8 PM local', () => {
  assert.equal(callTimeProblem('2026-12-18T15:00:00Z', 'America/Toronto', now), null);
  assert.match(
    callTimeProblem('2026-12-18T12:00:00Z', 'America/Toronto', now)!,
    /8:00 AM and 8:00 PM/,
  );
  assert.match(
    callTimeProblem('2026-12-18T01:30:00Z', 'America/Toronto', now)!,
    /8:00 AM and 8:00 PM/,
  );
  assert.match(callTimeProblem('2026-12-16T15:00:00Z', 'America/Toronto', now)!, /future/);
  assert.match(callTimeProblem('soon', 'America/Toronto', now)!, /Choose a time/);
});

const names = Object.fromEntries(job.requirements.map((r) => [r.id, r.requirement]));

test('the summary quotes each requirement and says how much was said, with no score', () => {
  const [done] = representativeScreens();
  const s = summarize(script().questions, done!.turns!, 'completed', names);
  const byId = Object.fromEntries(s.requirements.map((r) => [r.requirementId, r]));
  assert.equal(byId.java!.coverage, 'full');
  assert.equal(byId.kafka!.coverage, 'short');
  assert.equal(byId.payments!.coverage, 'short');
  assert.equal(byId.k8s!.coverage, 'none');
  assert.equal(byId.java!.at, 41);
  assert.match(byId.java!.quotes[0]!, /^At Northwind Bank/);
  assert.equal(s.facts.find((f) => f.key === 'pay')!.answer, 'Ninety works for me.');
  assert.deepEqual(s.candidateQuestions, ['Is the contract likely to extend past six months?']);
  assert.equal(s.durationSec, 545);
  assert.equal(s.needsPerson, false);
  assert.deepEqual(s.gaps, []);
  assert.ok(!('score' in s) && !('recommendation' in s));
});

test('asking for a person flags the screen and lists unanswered must-haves', () => {
  const [, wants] = representativeScreens();
  const s = summarize(script().questions, wants!.turns!, 'asked-for-person', names);
  assert.equal(s.needsPerson, true);
  assert.deepEqual(s.gaps, ['payments or banking systems']);
  assert.equal(summarize(script().questions, [], 'stopped').needsPerson, true);
});

test('long answers are shortened for quoting', () => {
  const long = 'word '.repeat(100);
  const s = summarize(
    script().questions,
    [{ speaker: 'candidate', questionId: 'req-java', at: 5, text: long }],
    'completed',
  );
  assert.ok(s.requirements[0]!.quotes[0]!.length <= 240);
  assert.ok(s.requirements[0]!.quotes[0]!.endsWith('…'));
});

test('durations read naturally', () => {
  assert.equal(formatDuration(545), '9 min 5 s');
  assert.equal(formatDuration(120), '2 min');
  assert.equal(formatDuration(40), '40 s');
});
