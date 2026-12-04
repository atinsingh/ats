import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assignmentNotes } from '../src/lib/vault/assignment.ts';

const today = '2026-12-04';

test('a contractor rolling off soon is marked ready to redeploy', () => {
  const notes = assignmentNotes([{ candidateProfileId: 'a', startDate: '2026-06-01', endDate: '2026-12-18' }], today);
  assert.deepEqual(notes.a, { label: 'Assignment ends in 14 days: ready to redeploy', tone: 'ok' });
});

test('someone mid-assignment or about to start is marked, someone whose placement ended is not', () => {
  const notes = assignmentNotes(
    [
      { candidateProfileId: 'busy', startDate: '2026-10-01', endDate: '2027-06-30' },
      { candidateProfileId: 'soon', startDate: '2026-12-20', endDate: '2027-03-01' },
      { candidateProfileId: 'done', startDate: '2026-01-01', endDate: '2026-11-30' },
    ],
    today,
  );
  assert.equal(notes.busy?.label, 'On assignment until Jun 30, 2027');
  assert.equal(notes.soon?.label, 'Starting an assignment Dec 20, 2026');
  assert.equal(notes.done, undefined);
});

test('rolling off wins over a later booking, and ends-today reads naturally', () => {
  const notes = assignmentNotes(
    [
      { candidateProfileId: 'a', startDate: '2027-01-10', endDate: '2027-05-01' },
      { candidateProfileId: 'a', startDate: '2026-09-01', endDate: '2026-12-04' },
    ],
    today,
  );
  assert.equal(notes.a?.label, 'Assignment ends today: ready to redeploy');
});
