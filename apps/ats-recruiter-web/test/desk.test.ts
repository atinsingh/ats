import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  deskLoad,
  deskRows,
  nextAction,
  representativeDesk,
  type DeskOrder,
} from '../src/lib/desk/desk.ts';

const tz = 'America/Toronto';
const now = new Date('2026-12-17T16:00:00Z'); // Thursday 11 AM Toronto

test('the desk puts the most urgent action first and names its rule', () => {
  const rows = deskRows(representativeDesk(now), now, tz);
  const by = Object.fromEntries(rows.map((r) => [r.order.id, r.action]));
  assert.equal(by['ord-cloud']!.label, 'Share a shortlist');
  assert.equal(by['ord-qa']!.label, 'Submit someone');
  assert.match(by['ord-qa']!.why, /Open 12 days with no submittal \(rule: 5\)/);
  assert.equal(by['ord-java']!.label, 'Chase Dana Whitfield for feedback');
  assert.equal(by['ord-bi']!.label, 'Record who gave this order');
  assert.equal(by['ord-pm']!.label, 'On track');
  assert.deepEqual(
    rows.map((r) => r.action.tone),
    ['danger', 'danger', 'warning', 'warning', 'ok'],
  );
  // Among the urgent ones, oldest first.
  assert.equal(rows[0]!.order.id, 'ord-qa');
});

test('closed orders are not on the desk', () => {
  const o: DeskOrder = { ...representativeDesk(now)[0]!, status: 'CLOSED' };
  assert.equal(deskRows([o], now, tz).length, 0);
});

test('a recent client reply means no chase', () => {
  const o: DeskOrder = { ...representativeDesk(now)[0]!, lastClientActivityAt: now.toISOString() };
  assert.equal(nextAction(o, now, tz).label, 'On track');
});

test('no chase while a reply or recorded decision is waiting', () => {
  const o: DeskOrder = { ...representativeDesk(now)[0]!, lastClientActivityAt: null };
  assert.match(nextAction(o, now, tz).label, /^Chase/);
  assert.doesNotMatch(nextAction({ ...o, repliesWaiting: 1 }, now, tz).label, /^Chase/);
});

test('desk load', () => {
  const rows = deskRows(representativeDesk(now), now, tz);
  assert.deepEqual(deskLoad(rows), { open: 5, needAction: 4, awaitingClient: 3, oldestDays: 12 });
  assert.equal(deskLoad([]).oldestDays, null);
});
