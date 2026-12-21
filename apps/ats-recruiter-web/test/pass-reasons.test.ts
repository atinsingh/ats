import assert from 'node:assert/strict';
import { test } from 'node:test';

import { debrief } from '../src/lib/ai-recruiter/draft.ts';
import {
  passReasonProblem,
  unclearPasses,
  type PassReason,
  type Submittal,
} from '../src/lib/submittals/submittals.ts';

let n = 0;
const row = (day: number, status: Submittal['status'], passReason?: PassReason, jobId = 'j') =>
  ({
    id: `s${++n}`,
    jobId,
    status,
    passReason,
    lastClientActivityAt: `2026-12-${String(day).padStart(2, '0')}T10:00:00Z`,
  }) as Submittal;
const unsaid = (day: number, jobId?: string) => row(day, 'client-passed', 'NOT_SAID', jobId);

test('three unclear passes in a row flag an order, two do not', () => {
  assert.equal(unclearPasses([unsaid(1), unsaid(2)], 'j').length, 0);
  assert.equal(unclearPasses([unsaid(1), unsaid(2), unsaid(3)], 'j').length, 3);
  assert.equal(unclearPasses([unsaid(1), unsaid(2), unsaid(3, 'other')], 'j').length, 0);
});

test('a clear reason, an interview or an offer ends the run', () => {
  const three = [unsaid(1), unsaid(2), unsaid(3)];
  assert.equal(unclearPasses([...three, row(4, 'client-passed', 'PAY')], 'j').length, 0);
  assert.equal(unclearPasses([...three, row(4, 'interview')], 'j').length, 0);
  assert.equal(unclearPasses([...three, row(4, 'offer')], 'j').length, 0);
  // An older clear reason does not excuse the newest three.
  assert.equal(
    unclearPasses([row(1, 'client-passed', 'PAY'), unsaid(5), unsaid(6), unsaid(7)], 'j').length,
    3,
  );
});

test('waiting people and passes from before reasons were asked for are left out', () => {
  const rows = [unsaid(1), unsaid(2), row(3, 'client-passed'), row(4, 'client-reviewing')];
  assert.equal(unclearPasses(rows, 'j').length, 0);
  assert.equal(unclearPasses([...rows, unsaid(5)], 'j').length, 3);
});

test('a recruiter must choose a reason, and say what fit means', () => {
  assert.match(passReasonProblem('', 'x')!, /Choose/);
  assert.match(passReasonProblem('FIT', '  ')!, /what did not fit/);
  assert.equal(passReasonProblem('FIT', 'Wants a faster pace'), null);
  assert.equal(passReasonProblem('NOT_SAID', ''), null);
});

test('the call request greets the contact and names nobody who was passed on', () => {
  const mail = debrief('Java Developer', 'Dana Lee');
  assert.match(mail.body, /^Hi Dana,/);
  assert.match(mail.body, /15 minutes/);
});
