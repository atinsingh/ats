import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  actionsFor,
  confirmed,
  dueText,
  holdUntil,
  kindText,
  parseMonths,
  privacyFailureMessage,
} from '../src/lib/privacy/privacy.ts';

const now = new Date('2026-11-30T12:00:00Z');

test('due text tracks the deadline and closed states', () => {
  assert.deepEqual(dueText({ status: 'OPEN', dueAt: '2026-12-20T12:00:00Z' }, now), { text: 'Due in 20 days', tone: 'muted' });
  assert.deepEqual(dueText({ status: 'OPEN', dueAt: '2026-12-01T12:00:00Z' }, now), { text: 'Due in 1 day', tone: 'warning' });
  assert.deepEqual(dueText({ status: 'OPEN', dueAt: '2026-11-30T12:00:00Z' }, now), { text: 'Due today', tone: 'danger' });
  assert.deepEqual(dueText({ status: 'OPEN', dueAt: '2026-11-27T12:00:00Z' }, now), { text: 'Overdue by 3 days', tone: 'danger' });
  assert.equal(dueText({ status: 'COMPLETED', dueAt: '2026-11-01T00:00:00Z' }, now).text, 'Done');
  assert.equal(dueText({ status: 'DECLINED', dueAt: '2026-11-01T00:00:00Z' }, now).text, 'Declined');
});

test('months must be whole and between 6 and 120', () => {
  assert.equal(parseMonths('24'), 24);
  assert.equal(parseMonths(' 6 '), 6);
  for (const bad of ['5', '121', '12.5', '', 'abc', '-12']) assert.equal(parseMonths(bad), null, bad);
});

test('hold lasts twelve months by default', () => {
  assert.equal(holdUntil(now), '2027-11-30T12:00:00.000Z');
});

test('irreversible steps need the exact word', () => {
  assert.ok(confirmed(' erase ', 'ERASE'));
  assert.ok(!confirmed('eras', 'ERASE'));
  assert.ok(!confirmed('', 'PURGE'));
});

test('actions follow kind and status', () => {
  assert.deepEqual(actionsFor({ kind: 'ACCESS', status: 'OPEN' }), ['export', 'decline']);
  assert.deepEqual(actionsFor({ kind: 'DELETION', status: 'OPEN' }), ['erase', 'decline']);
  assert.deepEqual(actionsFor({ kind: 'DELETION', status: 'COMPLETED' }), []);
  assert.deepEqual(actionsFor({ kind: 'RETENTION', status: 'OPEN' }), []);
  assert.equal(kindText('RETENTION'), 'Retention');
});

test('failure messages explain admin-only steps', () => {
  assert.match(privacyFailureMessage(403, true), /administrator/);
  assert.match(privacyFailureMessage(409), /no longer open/);
  assert.match(privacyFailureMessage(0), /reached/);
});

test('only firm admins see export, erase and decline (IATS-246)', async () => {
  const { canDecidePrivacy } = await import('../src/lib/privacy/privacy.ts');
  assert.equal(canDecidePrivacy(['RECRUITER', 'INTERVIEWER']), false);
  assert.equal(canDecidePrivacy(['RECRUITER', 'TENANT_ADMIN']), true);
  assert.equal(canDecidePrivacy(['COMPLIANCE_ADMIN']), true);
  assert.equal(canDecidePrivacy(undefined), true);
});
