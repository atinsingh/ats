import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  isBusinessDay,
  ontarioHolidays,
  promiseState,
  representativeOrders,
  scorecard,
  shortlistDueBy,
  timeLeft,
  type Order,
} from '../src/lib/promise/promise.ts';

const tz = 'America/Toronto';

test('Ontario holidays for 2026 and 2027, as observed', () => {
  assert.deepEqual([...ontarioHolidays(2026)].sort(), [
    '2026-01-01',
    '2026-02-16',
    '2026-04-03',
    '2026-05-18',
    '2026-07-01',
    '2026-09-07',
    '2026-10-12',
    '2026-12-25',
    '2026-12-28',
  ]);
  // 2027: Christmas on Saturday -> Monday 27, Boxing Day on Sunday -> Tuesday 28.
  const h27 = ontarioHolidays(2027);
  for (const d of ['2027-03-26', '2027-05-24', '2027-12-27', '2027-12-28'])
    assert.ok(h27.has(d), d);
});

test('weekends and holidays are not business days', () => {
  assert.equal(isBusinessDay(new Date('2026-12-24T17:00:00Z'), tz), true);
  assert.equal(isBusinessDay(new Date('2026-12-25T17:00:00Z'), tz), false);
  assert.equal(isBusinessDay(new Date('2026-12-26T17:00:00Z'), tz), false);
  assert.equal(isBusinessDay(new Date('2026-12-28T17:00:00Z'), tz), false);
});

test('the clock skips Christmas and Boxing Day', () => {
  // Thursday Dec 24, noon Toronto -> Tuesday Dec 29, noon.
  assert.equal(shortlistDueBy('2026-12-24T17:00:00Z', tz), '2026-12-29T17:00:00.000Z');
  // 10:30 PM Wednesday Dec 23 in Toronto is already Dec 24 in UTC; the firm's date decides,
  // so it is due 10:30 PM Thursday Dec 24 local.
  assert.equal(shortlistDueBy('2026-12-24T03:30:00Z', tz), '2026-12-25T03:30:00.000Z');
});

test('order states: met, missed, at risk, on track', () => {
  const base: Order = {
    id: 'o',
    title: 'T',
    client: 'C',
    openedAt: '2026-12-16T20:00:00Z',
    href: '/x',
  };
  assert.equal(
    promiseState({ ...base, firstShortlistAt: '2026-12-17T10:00:00Z' }, tz, new Date()),
    'met',
  );
  assert.equal(
    promiseState({ ...base, firstShortlistAt: '2026-12-17T21:00:00Z' }, tz, new Date()),
    'missed',
  );
  assert.equal(promiseState(base, tz, new Date('2026-12-17T21:00:00Z')), 'missed');
  assert.equal(promiseState(base, tz, new Date('2026-12-17T17:00:00Z')), 'at-risk');
  assert.equal(promiseState(base, tz, new Date('2026-12-17T10:00:00Z')), 'on-track');
});

test('the scorecard counts this month only and owes a free month after any miss', () => {
  const now = new Date('2026-12-17T21:30:00Z');
  const orders: Order[] = [
    {
      id: 'a',
      title: 'A',
      client: 'C',
      openedAt: '2026-12-10T15:00:00Z',
      firstShortlistAt: '2026-12-10T18:00:00Z',
      href: '/',
    },
    { id: 'b', title: 'B', client: 'C', openedAt: '2026-12-16T20:00:00Z', href: '/' },
    { id: 'c', title: 'C', client: 'C', openedAt: '2026-12-17T20:00:00Z', href: '/' },
    { id: 'old', title: 'Old', client: 'C', openedAt: '2026-11-20T15:00:00Z', href: '/' },
  ];
  assert.deepEqual(scorecard(orders, tz, now), {
    month: '2026-12',
    orders: 3,
    met: 1,
    missed: 1,
    open: 1,
    atRisk: 0,
    nextMonthFree: true,
  });
  assert.equal(scorecard(orders.slice(0, 1), tz, now).nextMonthFree, false);
});

test('time left reads plainly', () => {
  const now = new Date('2026-12-17T12:00:00Z');
  assert.equal(timeLeft('2026-12-17T15:20:00Z', now), '3h 20m left');
  assert.equal(timeLeft('2026-12-17T12:45:00Z', now), '45m left');
  assert.equal(timeLeft('2026-12-17T10:00:00Z', now), 'overdue by 2h');
  assert.equal(timeLeft('2026-12-19T13:00:00Z', now), '2d 1h left');
});

test('sample orders never show a miss; one is at risk on business days', () => {
  for (const iso of ['2026-12-21T14:00:00Z', '2026-12-24T16:00:00Z', '2027-03-25T13:00:00Z']) {
    const now = new Date(iso);
    const states = representativeOrders(now, tz).map((o) => promiseState(o, tz, now));
    assert.deepEqual(states, ['met', 'at-risk', 'on-track'], iso);
  }
  // Nothing can fall due on a weekend or holiday, so the sample has nothing at risk then.
  for (const iso of ['2026-12-26T16:00:00Z', '2027-03-26T13:00:00Z']) {
    const now = new Date(iso);
    const states = representativeOrders(now, tz).map((o) => promiseState(o, tz, now));
    assert.deepEqual(states, ['met', 'on-track', 'on-track'], iso);
  }
});
