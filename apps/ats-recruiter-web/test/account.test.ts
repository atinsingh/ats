import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  accountActions,
  accountTotals,
  contactSummaries,
  representativeAccount,
  sinceText,
  type AccountContact,
  type AccountOrder,
} from '../src/lib/accounts/account.ts';

const now = new Date('2026-12-18T15:00:00Z');
const { contacts, orders } = representativeAccount(now);

test('contacts list primary first and count the orders each gave', () => {
  const s = contactSummaries(contacts, orders, now);
  assert.equal(s[0]!.fullName, 'Dana Whitfield');
  assert.equal(s[0]!.ordersGiven, 2);
  assert.equal(s[0]!.openOrders, 2);
  assert.equal(s[0]!.daysSinceContact, 9);
  const raj = s.find((c) => c.id === 'c-raj')!;
  assert.equal(raj.placed, 1);
  assert.equal(s.at(-1)!.active, false);
});

test('actions name the rule and come most urgent first', () => {
  const a = accountActions(contacts, orders, now);
  const ids = a.map((x) => x.id);
  assert.deepEqual(ids.slice(0, 2).sort(), ['nosub-ord-sre', 'quiet-c-dana']);
  assert.ok(ids.includes('nopic-ord-bi'));
  assert.ok(ids.includes('gone-ord-qa'));
  // Tom is inactive, so he is not asked to be called even though his order waits.
  assert.ok(!ids.includes('quiet-c-tom'));
  assert.match(a.find((x) => x.id === 'quiet-c-dana')!.why, /no contact in 9 days \(rule: 7\)/);
  // Closed orders raise nothing.
  assert.ok(!ids.some((i) => i.endsWith('ord-data')));
});

test('an account with no contacts asks for them', () => {
  const a = accountActions([], [], now);
  assert.deepEqual(
    a.map((x) => x.id),
    ['nocontacts'],
  );
});

test('no active primary asks for one', () => {
  const c: AccountContact[] = [{ ...contacts[1]! }];
  assert.ok(accountActions(c, [], now).some((x) => x.id === 'noprimary'));
});

test('a recently contacted PIC is not flagged', () => {
  const c: AccountContact[] = [{ ...contacts[0]!, lastContactAt: now.toISOString() }];
  const o: AccountOrder[] = [orders[0]!];
  assert.ok(!accountActions(c, o, now).some((x) => x.id.startsWith('quiet')));
});

test('totals', () => {
  assert.deepEqual(accountTotals(orders), {
    openOrders: 4,
    withPic: 3,
    awaitingClient: 3,
    placed: 1,
    fillRate: 0.2,
  });
  assert.equal(accountTotals([]).fillRate, null);
});

test('since text', () => {
  assert.equal(sinceText(null), 'never');
  assert.equal(sinceText(0), 'today');
  assert.equal(sinceText(1), '1 day ago');
  assert.equal(sinceText(9), '9 days ago');
});
