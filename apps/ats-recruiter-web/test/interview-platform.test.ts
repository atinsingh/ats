import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_RUBRIC,
  bookingUrl,
  cleanKit,
  debriefRows,
  emptyArea,
  guestUrl,
  keyFromName,
  kitProblem,
  scorecardProblem,
  slotInstants,
  slotsProblem,
} from '../src/lib/interviews/platform.ts';

const area = (key: string, name: string) => ({ key, name, description: '', questions: ['Tell me about it'], rubric: { ...DEFAULT_RUBRIC } });

test('keys come from names and never repeat', () => {
  assert.equal(keyFromName('System design'), 'system-design');
  assert.equal(keyFromName('C++ / Rust'), 'c-rust');
  assert.equal(keyFromName('Java', ['java']), 'java-2');
  assert.equal(keyFromName('!!!'), 'area');
  assert.equal(emptyArea(['area']).key, 'area-2');
});

test('a kit needs a name, a sane length, and a full rubric for every area', () => {
  const ok = { name: 'Technical', durationMinutes: 60, focusAreas: [area('java', 'Java')] };
  assert.equal(kitProblem(ok), null);
  assert.match(kitProblem({ ...ok, name: ' ' }) ?? '', /name/);
  assert.match(kitProblem({ ...ok, durationMinutes: 5 }) ?? '', /10 to 480/);
  assert.match(kitProblem({ ...ok, focusAreas: [] }) ?? '', /at least one/);
  assert.match(kitProblem({ ...ok, focusAreas: [area('java', 'Java'), area('java', 'Kotlin')] }) ?? '', /share the key/);
  const noAnchor = { ...area('java', 'Java'), rubric: { ...DEFAULT_RUBRIC, '3': ' ' } };
  assert.match(kitProblem({ ...ok, focusAreas: [noAnchor] }) ?? '', /what a 3 looks like/);
});

test('cleaning drops blank questions and trims', () => {
  const k = cleanKit({
    name: ' Screen ',
    interviewType: 'PHONE',
    focusAreas: [{ ...area('m', ' Motivation '), questions: [' Why us? ', ' '] }],
  });
  assert.equal(k.name, 'Screen');
  assert.equal(k.focusAreas[0]?.name, 'Motivation');
  assert.deepEqual(k.focusAreas[0]?.questions, ['Why us?']);
  assert.equal(k.focusAreas[0]?.description, null);
});

test('a scorecard needs at least one score and evidence behind each score', () => {
  const names = new Map([['java', 'Java']]);
  assert.match(scorecardProblem([{ area: 'java', score: null, note: '' }], names) ?? '', /at least one/);
  assert.match(scorecardProblem([{ area: 'java', score: 3, note: ' ' }], names) ?? '', /behind your score for Java/);
  assert.equal(scorecardProblem([{ area: 'java', score: 3, note: 'Tuned GC' }, { area: 'x', score: null, note: '' }], names), null);
});

test('offered times are de-duplicated, sorted and checked against the notice window', () => {
  const iso = (d: string, t: string) => new Date(`${d}T${t}:00Z`).toISOString();
  const rows = [
    { date: '2026-12-05', time: '15:00' },
    { date: '2026-12-04', time: '09:30' },
    { date: '2026-12-05', time: '15:00' },
    { date: '', time: '10:00' },
  ];
  const s = slotInstants(rows, iso);
  assert.deepEqual(s, ['2026-12-04T09:30:00.000Z', '2026-12-05T15:00:00.000Z']);
  const now = new Date('2026-12-01T12:00:00Z');
  assert.equal(slotsProblem(s, now), null);
  assert.match(slotsProblem([], now) ?? '', /at least one/);
  assert.match(slotsProblem(['2026-12-01T13:00:00.000Z'], now) ?? '', /2 hours/);
  assert.match(slotsProblem(['2027-03-01T13:00:00.000Z'], now) ?? '', /60 days/);
});

test('links carry only the token', () => {
  assert.equal(bookingUrl('https://jobs.example.com/', 'abc_-1'), 'https://jobs.example.com/interviews/book/abc_-1');
  assert.equal(guestUrl('https://jobs.example.com', 'x y'), 'https://jobs.example.com/interviews/score/x%20y');
});

test('the debrief names people and guests, with no totals', () => {
  const rows = debriefRows(
    {
      guests: [{ guestLinkId: 'g1', name: 'Dana Lee', organization: 'Acme Bank', submitted: true }],
      areas: [
        {
          key: 'java',
          name: 'Java',
          scores: [
            { interviewerUserId: 'u1', score: 3, note: 'Solid' },
            { guestLinkId: 'g1', score: 4, note: 'Great' },
            { interviewerUserId: 'u9', score: null },
          ],
        },
      ],
    },
    new Map([['u1', 'Ana Ruiz']]),
  );
  assert.deepEqual(
    rows[0]?.cells.map((c) => c.who),
    ['Ana Ruiz', 'Dana Lee (Acme Bank)', 'Teammate'],
  );
  assert.equal(Object.keys(rows[0] ?? {}).includes('average'), false);
});
