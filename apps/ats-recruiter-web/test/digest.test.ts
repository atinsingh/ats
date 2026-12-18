import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  buildDigest,
  DEFAULT_DIGEST,
  DIGEST_TIMES,
  digestText,
  formatTime,
  isDue,
  MAX_ITEMS,
  nextSendLabel,
  type DigestInputs,
} from '../src/lib/digest/digest.ts';
import { representativeDigestInputs } from '../src/lib/digest/representative.ts';

const none: DigestInputs = {
  interviewsToday: [],
  replies: [],
  submittalsWaiting: [],
  ordersWithoutShortlist: [],
  trustFlags: 0,
  reviewWaiting: 0,
};

test('times format for people and the settings list runs 6:00 to 10:00', () => {
  assert.equal(formatTime('08:00'), '8:00 AM');
  assert.equal(formatTime('00:30'), '12:30 AM');
  assert.equal(formatTime('12:00'), '12:00 PM');
  assert.equal(formatTime('14:05'), '2:05 PM');
  assert.equal(DIGEST_TIMES[0], '06:00');
  assert.equal(DIGEST_TIMES.at(-1), '10:00');
  assert.ok(DIGEST_TIMES.includes(DEFAULT_DIGEST.time));
});

test('an empty day says so in one line', () => {
  const d = buildDigest(none, 'Sam');
  assert.equal(d.empty, true);
  assert.equal(d.sections.length, 0);
  assert.equal(d.subject, 'Nothing needs you this morning');
  assert.match(d.greeting, /Nothing needs you/);
});

test('sections come in order of urgency and skip what is empty', () => {
  const d = buildDigest(representativeDigestInputs(), 'Sam');
  assert.deepEqual(
    d.sections.map((s) => s.id),
    ['interviews', 'replies', 'submittals', 'orders', 'trust', 'review'],
  );
  assert.equal(d.subject, 'Today: 2 interviews today and 5 more things');
  const only = buildDigest({ ...none, trustFlags: 1 }, 'Sam');
  assert.deepEqual(
    only.sections.map((s) => s.title),
    ['1 trust flag to review'],
  );
  assert.equal(only.subject, 'Today: 1 trust flag to review');
});

test('interviews sort by time and replies put interested people first', () => {
  const d = buildDigest(representativeDigestInputs(), 'Sam');
  assert.deepEqual(d.sections[0]!.items, [
    '10:30 AM Marcus Lee with Halcyon Health',
    '2:00 PM Priya Raman with Northwind Bank',
  ]);
  assert.equal(d.sections[1]!.items[0], 'Daniel Okafor is interested (Data Engineer)');
  assert.equal(d.sections[1]!.title, '3 new replies');
});

test('a submittal only counts as waiting after three days, longest first', () => {
  const d = buildDigest(
    {
      ...none,
      submittalsWaiting: [
        { candidate: 'A', client: 'X', days: 3 },
        { candidate: 'B', client: 'Y', days: 2 },
        { candidate: 'C', client: 'Z', days: 9 },
      ],
    },
    'Sam',
  );
  assert.deepEqual(d.sections[0]!.items, ['C at Z, 9 days', 'A at X, 3 days']);
  assert.equal(
    buildDigest({ ...none, submittalsWaiting: [{ candidate: 'B', client: 'Y', days: 2 }] }, 'Sam')
      .empty,
    true,
  );
});

test('long sections are capped and the rest counted', () => {
  const replies = Array.from({ length: MAX_ITEMS + 3 }, (_, i) => ({
    name: `P${i}`,
    job: 'Role',
    label: 'question' as const,
  }));
  const items = buildDigest({ ...none, replies }, 'Sam').sections[0]!.items;
  assert.equal(items.length, MAX_ITEMS + 1);
  assert.equal(items.at(-1), 'and 3 more');
});

test('opt-outs are shown as recorded, never as a follow-up', () => {
  const d = buildDigest(
    { ...none, replies: [{ name: 'Lee', job: 'QA', label: 'opt-out' }] },
    'Sam',
  );
  assert.equal(d.sections[0]!.items[0], 'Lee asked not to be contacted (QA)');
});

test('the text body links every section and says how to turn it off', () => {
  const text = digestText(buildDigest(representativeDigestInputs(), 'Sam'), 'https://app.example');
  assert.match(text, /^Good morning Sam\./);
  assert.match(text, /https:\/\/app\.example\/recruiter\/interviews/);
  assert.match(text, /https:\/\/app\.example\/recruiter\/review/);
  assert.match(text, /turn this off/);
});

// Toronto is UTC-5 in December. 2026-12-16 is a Wednesday, 2026-12-19 a Saturday.
const tz = DEFAULT_DIGEST;
const toronto = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00-05:00`);

test('due at or after the chosen local time, once a day', () => {
  assert.equal(isDue(tz, toronto('2026-12-16', '07:59')), false);
  assert.equal(isDue(tz, toronto('2026-12-16', '08:00')), true);
  assert.equal(isDue(tz, toronto('2026-12-16', '11:00')), true, 'catches up after a missed tick');
  assert.equal(isDue(tz, toronto('2026-12-16', '08:05'), '2026-12-16'), false);
  assert.equal(isDue(tz, toronto('2026-12-17', '08:05'), '2026-12-16'), true);
});

test('weekends are skipped unless asked for, and off means never', () => {
  assert.equal(isDue(tz, toronto('2026-12-19', '09:00')), false);
  assert.equal(isDue({ ...tz, weekdaysOnly: false }, toronto('2026-12-19', '09:00')), true);
  assert.equal(isDue({ ...tz, on: false }, toronto('2026-12-16', '09:00')), false);
});

test('uses the recruiter time zone, not the server clock', () => {
  const vancouver = { ...tz, timeZone: 'America/Vancouver' };
  // 8:30 AM in Toronto is 5:30 AM in Vancouver.
  assert.equal(isDue(vancouver, toronto('2026-12-16', '08:30')), false);
  assert.equal(isDue(vancouver, toronto('2026-12-16', '11:00')), true);
});

test('the next send is described in plain words', () => {
  assert.equal(nextSendLabel(tz, toronto('2026-12-16', '07:00')), 'Today at 8:00 AM');
  assert.equal(nextSendLabel(tz, toronto('2026-12-16', '09:00')), 'Tomorrow at 8:00 AM');
  assert.equal(nextSendLabel(tz, toronto('2026-12-18', '09:00')), 'Monday at 8:00 AM');
  assert.equal(nextSendLabel(tz, toronto('2026-12-19', '07:00')), 'Monday at 8:00 AM');
  assert.equal(
    nextSendLabel(tz, toronto('2026-12-16', '07:00'), '2026-12-16'),
    'Tomorrow at 8:00 AM',
  );
  assert.equal(nextSendLabel({ ...tz, on: false }, toronto('2026-12-16', '07:00')), null);
});
