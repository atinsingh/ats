import { test } from 'node:test';
import assert from 'node:assert/strict';

import { ago, applyState, counts, isTypingTarget, parseState, step, toQuery, withStage, type QueueRow } from '../src/lib/applications/queue.ts';

const row = (id: string, extra: Partial<QueueRow> = {}): QueueRow => ({
  applicationId: id,
  candidateId: `c-${id}`,
  jobId: 'j',
  name: `Person ${id}`,
  city: 'Toronto',
  stage: 'APPLIED',
  appliedAt: `2026-12-0${id}T10:00:00Z`,
  version: 0,
  resumeId: 'r',
  parserStatus: 'PARSED',
  verified: 0,
  clarify: 0,
  notShown: 0,
  otherApplications: 0,
  ...extra,
});

test('state round-trips through the URL and defaults stay out of it', () => {
  const s = parseState({ job: 'j1', view: 'screening', sort: 'newest', q: 'chen', flag: 'questions', app: 'a9' });
  assert.deepEqual(parseState(Object.fromEntries(new URLSearchParams(toQuery(s)))), s);
  assert.equal(toQuery(parseState({ job: 'j1' })), '?job=j1');
});

test('unknown view, sort and flag values fall back safely', () => {
  const s = parseState({ view: 'drop table', sort: 'x', flag: 'y' });
  assert.equal(s.view, 'needs-review');
  assert.equal(s.sort, 'oldest');
  assert.equal(s.flag, null);
});

test('needs review is applied only, oldest first, and the ordering is explicit', () => {
  const rows = [row('3'), row('1'), row('2', { stage: 'SCREENING' })];
  assert.deepEqual(applyState(rows, { view: 'needs-review', sort: 'oldest', q: '', flag: null }).map((r) => r.applicationId), ['1', '3']);
});

test('duplicate names stay separate rows with a stable order', () => {
  const rows = [row('2', { name: 'Alex Chen', city: 'Waterloo' }), row('1', { name: 'Alex Chen', city: 'Markham' })];
  const out = applyState(rows, { view: 'needs-review', sort: 'name', q: 'alex', flag: null });
  assert.deepEqual(out.map((r) => r.city), ['Markham', 'Waterloo']);
});

test('flags filter to open questions and unreadable resumes', () => {
  const rows = [row('1', { clarify: 1 }), row('2', { parserStatus: 'FAILED' }), row('3')];
  assert.deepEqual(applyState(rows, { view: 'needs-review', sort: 'oldest', q: '', flag: 'questions' }).map((r) => r.applicationId), ['1']);
  assert.deepEqual(applyState(rows, { view: 'needs-review', sort: 'oldest', q: '', flag: 'unreadable' }).map((r) => r.applicationId), ['2']);
});

test('after a move takes the row out of the view, next opens the person who was below it', () => {
  const rows = [row('1'), row('2'), row('3')];
  const moved = withStage(rows, '2', 'SCREENING', 1);
  const visible = applyState(moved, { view: 'needs-review', sort: 'oldest', q: '', flag: null });
  assert.equal(step(visible, '2', 1, 1), '3');
  assert.equal(step(visible, '2', -1, 1), '1');
  assert.equal(counts(moved)['needs-review'], 2);
  assert.equal(counts(moved).screening, 1);
});

test('next and previous stop at the ends', () => {
  const v = [row('1'), row('2')];
  assert.equal(step(v, '2', 1), '2');
  assert.equal(step(v, '1', -1), '1');
  assert.equal(step([], '1', 1), null);
});

test('shortcuts stay quiet while someone is typing or in a dialog', () => {
  assert.equal(isTypingTarget({ tagName: 'TEXTAREA' }), true);
  assert.equal(isTypingTarget({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(isTypingTarget({ tagName: 'BUTTON', closest: (s: string) => (s.includes('dialog') ? {} : null) }), true);
  assert.equal(isTypingTarget({ tagName: 'BUTTON', closest: () => null }), false);
});

test('ago is compact', () => {
  const now = Date.parse('2026-12-17T12:00:00Z');
  assert.equal(ago('2026-12-17T11:59:30Z', now), 'now');
  assert.equal(ago('2026-12-17T09:00:00Z', now), '3h');
  assert.equal(ago('2026-12-14T12:00:00Z', now), '3d');
});

test('canMoveApplications hides moves from hiring managers only', async () => {
  const { canMoveApplications } = await import('../src/lib/applications/queue.ts');
  assert.equal(canMoveApplications(null), true);
  assert.equal(canMoveApplications(['RECRUITER']), true);
  assert.equal(canMoveApplications(['ROLE_TENANT_ADMIN']), true);
  assert.equal(canMoveApplications(['HIRING_MANAGER']), false);
  assert.equal(canMoveApplications(['HIRING_MANAGER', 'RECRUITER']), true);
  assert.equal(canMoveApplications([]), false);
});
