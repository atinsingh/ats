import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bucketOf,
  canOrder,
  checksFailureMessage,
  noteProblem,
  openCheckFor,
  resultText,
  stepsFor,
  waitText,
  type Adverse,
  type Check,
} from '../src/lib/checks/checks.ts';

const none: Adverse = {
  decision: null,
  stage: null,
  preNoticeSentAt: null,
  waitUntil: null,
  disputeOpenedAt: null,
  finalNoticeSentAt: null,
  noticeChannel: null,
  assessmentNote: null,
  decidedAt: null,
  decidedByUserId: null,
};

function check(p: Partial<Check>): Pick<Check, 'status' | 'result' | 'adverse' | 'provider'> {
  return { status: 'COMPLETE', result: null, adverse: none, provider: 'mock', ...p };
}

test('open checks can be refreshed or cancelled, nothing else', () => {
  for (const status of ['INVITED', 'IN_PROGRESS', 'ACTION_REQUIRED'] as const) {
    assert.deepEqual(stepsFor(check({ status })), ['refresh', 'cancel']);
  }
  assert.deepEqual(stepsFor(check({ status: 'ORDER_FAILED' })), []);
});

test('a clear result can only proceed; a flagged one can also start adverse action', () => {
  assert.deepEqual(stepsFor(check({ result: 'CLEAR' })), ['proceed']);
  assert.deepEqual(stepsFor(check({ result: 'RESTRICTED' })), ['proceed']);
  assert.deepEqual(stepsFor(check({ result: 'REVIEW' })), ['proceed', 'preNotice']);
  assert.deepEqual(stepsFor(check({ result: 'CRITERIA_NOT_MET' })), ['proceed', 'preNotice']);
});

test('adverse action steps follow the stage', () => {
  const pre = { ...none, stage: 'PRE_NOTICE_SENT' as const };
  assert.deepEqual(stepsFor(check({ result: 'REVIEW', adverse: pre })), ['proceed', 'dispute', 'final']);
  // A corrected clear result can only proceed.
  assert.deepEqual(stepsFor(check({ result: 'CLEAR', adverse: pre })), ['proceed']);
  assert.deepEqual(stepsFor(check({ result: 'REVIEW', adverse: { ...none, stage: 'DISPUTED' } })), ['refresh', 'proceed', 'resolve']);
  assert.deepEqual(
    stepsFor(check({ result: 'REVIEW', adverse: { ...none, stage: 'FINAL_NOTICE_SENT', decision: 'ADVERSE_ACTION' } })),
    [],
  );
  assert.deepEqual(stepsFor(check({ result: 'CLEAR', adverse: { ...none, decision: 'PROCEED' } })), []);
});

test('buckets put work for a person first', () => {
  assert.equal(bucketOf(check({ result: 'CLEAR' })), 'decide');
  assert.equal(bucketOf(check({ result: 'CLEAR', adverse: { ...none, decision: 'PROCEED' } })), 'done');
  assert.equal(bucketOf(check({ status: 'INVITED' })), 'waiting');
  assert.equal(bucketOf(check({ status: 'ACTION_REQUIRED' })), 'decide');
  assert.equal(bucketOf(check({ result: 'REVIEW', adverse: { ...none, stage: 'DISPUTED' } })), 'decide');
  assert.equal(bucketOf(check({ status: 'CANCELLED' })), 'done');
});

test('result words never read as a decision', () => {
  for (const r of ['CLEAR', 'REVIEW', 'CRITERIA_NOT_MET', 'RESTRICTED', 'NOT_APPLICABLE'] as const) {
    const t = resultText(r)!.text.toLowerCase();
    assert.ok(!/\b(reject|fail|pass|hire|decline)/.test(t), t);
  }
  assert.equal(resultText(null), null);
});

test('waiting period', () => {
  const now = new Date('2026-12-08T12:00:00Z');
  assert.equal(waitText('2026-12-08T11:59:00Z', now).over, true);
  const w = waitText('2026-12-09T12:00:00Z', now);
  assert.equal(w.over, false);
  assert.match(w.text, /^Candidate can respond until /);
  assert.equal(waitText(null, now).over, false);
});

test('ordering needs kinds, an email and the disclosure', () => {
  assert.equal(canOrder(['IDENTITY'], 'pat@example.com', true), null);
  assert.ok(canOrder([], 'pat@example.com', true));
  assert.ok(canOrder(['IDENTITY'], 'pat', true));
  assert.ok(canOrder(['IDENTITY'], 'pat@example.com', false));
});

test('the assessment must say something', () => {
  assert.ok(noteProblem('too short'));
  assert.equal(noteProblem('Offence from 2014, unrelated to warehouse duties.'), null);
  assert.ok(noteProblem('x'.repeat(4001)));
});

test('failure messages', () => {
  assert.equal(checksFailureMessage(403), 'You do not have access to background checks.');
  assert.equal(checksFailureMessage(403, null, true), 'Only a firm administrator can change these settings.');
  assert.equal(checksFailureMessage(409, 'Make an offer before ordering a background check'), 'Make an offer before ordering a background check');
  assert.equal(checksFailureMessage(409), 'That step is not allowed right now. Refresh the page.');
  assert.equal(checksFailureMessage(0), 'The application service could not be reached. Try again in a minute.');
});

test('an open check for the application replaces the order form; finished ones do not', () => {
  const checks = [
    { applicationId: 'a1', status: 'CANCELLED' as const },
    { applicationId: 'a1', status: 'INVITED' as const },
    { applicationId: 'a2', status: 'COMPLETE' as const },
  ];
  assert.equal(openCheckFor(checks, 'a1')?.status, 'INVITED');
  assert.equal(openCheckFor(checks, 'a2'), null);
  assert.equal(openCheckFor(checks, 'a3'), null);
});
