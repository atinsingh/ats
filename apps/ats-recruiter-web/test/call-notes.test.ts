import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { AiArtifact } from '@jobocate/api-sdk';

import { MAX_CALL_NOTES, callNoteRequest, callNoteViews, callNotesError } from '../src/lib/calls/call-notes.ts';

test('notes must be there and not too long', () => {
  assert.match(callNotesError('  ')!, /Write what was said/);
  assert.match(callNotesError('x'.repeat(MAX_CALL_NOTES + 1))!, /under 8,000/);
  assert.equal(callNotesError('Available from Jan.'), null);
});

test('the request always needs a person to approve', () => {
  const r = callNoteRequest('c1', '  Wants $70/h. ', { applicationId: 'a1', jobId: null, key: 'k1' });
  assert.equal(r.kind, 'CALL_NOTE');
  assert.equal(r.reviewRequired, true);
  assert.deepEqual(r.inputs, { notes: 'Wants $70/h.' });
  assert.equal(r.relatedApplicationId, 'a1');
  assert.equal(r.relatedJobId, undefined);
  assert.equal(r.idempotencyKey, 'call-note:c1:k1');
});

test('views keep approved and waiting notes, newest first', () => {
  const a = (id: string, status: string, createdAt: string, kind = 'CALL_NOTE', outputText: string | null = 'Notes') =>
    ({ id, status, createdAt, kind, outputText }) as unknown as AiArtifact;
  const v = callNoteViews([
    a('1', 'APPROVED', '2026-12-01T10:00:00Z'),
    a('2', 'READY_FOR_REVIEW', '2026-12-03T10:00:00Z'),
    a('3', 'REJECTED', '2026-12-04T10:00:00Z'),
    a('4', 'APPROVED', '2026-12-04T10:00:00Z', 'COVER_LETTER'),
    a('5', 'DRAFT', '2026-12-02T10:00:00Z', 'CALL_NOTE', null),
  ]);
  assert.deepEqual(v.map((x) => [x.id, x.state]), [
    ['2', 'waiting'],
    ['5', 'waiting'],
    ['1', 'approved'],
  ]);
  assert.equal(v[1]!.text, 'Sorting your notes…');
});
