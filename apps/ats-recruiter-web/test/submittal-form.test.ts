import assert from 'node:assert/strict';
import { test } from 'node:test';

import { canSubmit, marginNote, parseRate, submitError } from '../src/lib/submittals/form.ts';

test('only open, worked applications can be submitted', () => {
  assert.equal(canSubmit('SHORTLISTED'), true);
  assert.equal(canSubmit('OFFERED'), true);
  assert.equal(canSubmit('APPLIED'), false);
  assert.equal(canSubmit('REJECTED'), false);
  assert.equal(canSubmit('HIRED'), false);
});

test('rates: empty is allowed, junk and zero are not', () => {
  assert.equal(parseRate(''), null);
  assert.equal(parseRate(' $95 '), 95);
  assert.equal(parseRate('92.50'), 92.5);
  assert.equal(parseRate('0'), 'invalid');
  assert.equal(parseRate('9.999'), 'invalid');
  assert.equal(parseRate('abc'), 'invalid');
});

test('margin note warns below the floor and stops a loss', () => {
  assert.equal(marginNote(null, 70), null);
  assert.deepEqual(marginNote(100, 70), { text: 'Margin 30%.', tone: 'ok' });
  assert.equal(marginNote(100, 90)?.tone, 'warn');
  assert.equal(marginNote(100, 110)?.tone, 'danger');
});

test('service errors read as words', () => {
  const again = submitError(
    409,
    JSON.stringify({ error: { code: 'SUBMITTAL_ALREADY_WITH_CLIENT', message: 'This person was submitted to this client on 2026-10-01. Confirm before submitting them to the same client again.' } }),
  );
  assert.equal(again.needsResubmitConfirm, true);
  assert.match(again.message, /2026-10-01/);
  assert.equal(submitError(409, '{"error":{"code":"SUBMITTAL_DUPLICATE"}}').message, 'This application already has a submittal waiting or sent.');
  assert.equal(submitError(403, '').message, 'Your role cannot submit candidates to clients.');
  assert.equal(submitError(500, '<html>').message, 'The submittal could not be saved. Try again.');
});
