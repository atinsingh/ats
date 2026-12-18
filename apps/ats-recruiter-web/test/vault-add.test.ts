import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addOutcome } from '../src/lib/vault/add-to-job.ts';

test('adding from the ranking reports each answer in words', () => {
  assert.deepEqual(addOutcome(201, '{"id":"a1"}'), { kind: 'added', applicationId: 'a1' });
  assert.equal(addOutcome(201, 'oops').kind, 'failed');
  assert.deepEqual(addOutcome(409, '{"error":{"code":"APPLICATION_DUPLICATE"}}'), { kind: 'already', message: 'Already on this job.' });
  const denied = addOutcome(403, '');
  assert.ok(denied.kind === 'failed' && /not allowed/.test(denied.message));
  assert.equal(addOutcome(500, '').kind, 'failed');
});
