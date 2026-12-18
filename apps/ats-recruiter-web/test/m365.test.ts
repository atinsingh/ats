import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AiArtifact } from '@jobocate/api-sdk';
import { approvedEmails, defaultSubject, m365ErrorText, subjectProblem } from '../src/lib/m365/m365.ts';

const a = (over: Partial<AiArtifact>): AiArtifact => ({
  id: 'x',
  kind: 'CANDIDATE_UPDATE',
  subjectEntityType: 'APPLICATION',
  subjectEntityId: 'app',
  promptVersion: 'v1',
  modelVersion: 'stub',
  status: 'APPROVED',
  reviewRequired: true,
  outputText: 'Hi Sam',
  createdAt: '2026-12-01T10:00:00Z',
  approvedAt: '2026-12-01T11:00:00Z',
  ...over,
});

test('only approved candidate emails are offered, newest first, marked when sent', () => {
  const rows = approvedEmails(
    [
      a({ id: '1' }),
      a({ id: '2', kind: 'REJECTION_EMAIL', approvedAt: '2026-12-02T11:00:00Z' }),
      a({ id: '3', status: 'READY_FOR_REVIEW' }),
      a({ id: '4', kind: 'CALL_NOTE' }),
      a({ id: '5', outputText: '  ' }),
    ],
    ['1'],
  );
  assert.deepEqual(rows.map((r) => [r.id, r.sent]), [['2', false], ['1', true]]);
});

test('subjects default from the kind and job, and stay one line', () => {
  assert.equal(defaultSubject('CANDIDATE_UPDATE', 'Java Developer'), 'Update on Java Developer');
  assert.equal(defaultSubject('REJECTION_EMAIL', null), 'Your application');
  assert.equal(subjectProblem(''), 'Add a subject.');
  assert.equal(subjectProblem('a\nb'), 'Keep the subject on one line.');
  assert.equal(subjectProblem('x'.repeat(201)), 'Keep the subject to 200 characters.');
  assert.equal(subjectProblem('Update'), null);
});

test('server errors become actions', () => {
  assert.match(m365ErrorText(409, '{"error":{"code":"M365_NOT_CONNECTED"}}'), /Connect your Microsoft 365/);
  assert.equal(m365ErrorText(409, '{"error":{"code":"M365_ALREADY_SENT"}}'), 'This email was already sent.');
  assert.match(m365ErrorText(502, 'not json'), /did not accept/);
});
