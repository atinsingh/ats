import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  bulkAddText,
  buildPeople,
  closeToName,
  editDistance,
  markParts,
  parseQuery,
  searchPeople,
  type Person,
} from '../src/lib/candidates/workbench.ts';

const person = (id: string, fullName: string, headline: string | null = null): Person => ({
  id,
  fullName,
  email: `${id}@example.com`,
  headline,
  city: null,
  resume: 'read',
  orders: [],
});
const people = [
  person('1', 'Quinn Lefebvre', 'Java Developer'),
  person('2', 'Sam Smith-Jones', 'Payroll Manager'),
  person('3', 'José Álvarez', 'Data Engineer'),
  person('4', 'Robin Tremblay', 'Nurse'),
];
const ids = (q: string, resume: Record<string, string[]> = {}) =>
  searchPeople(people, q, new Map(Object.entries(resume).map(([k, v]) => [k, new Set(v)]))).map(
    (h) => h.person.id,
  );

test('Boolean words: AND by default, OR, NOT, minus and phrases', () => {
  assert.deepEqual(parseQuery('java kafka'), {
    groups: [['java'], ['kafka']],
    not: [],
    strict: false,
  });
  assert.deepEqual(parseQuery('java OR kotlin aws'), {
    groups: [['java', 'kotlin'], ['aws']],
    not: [],
    strict: true,
  });
  assert.deepEqual(parseQuery('"spring boot" NOT manager -lead'), {
    groups: [['spring boot']],
    not: ['manager', 'lead'],
    strict: true,
  });
  assert.deepEqual(parseQuery('OR java'), { groups: [['java']], not: [], strict: true });
  assert.deepEqual(parseQuery('  '), { groups: [], not: [], strict: false });
});

test('a misspelled, hyphenated or accented name still finds the person', () => {
  assert.deepEqual(ids('lefebvre'), ['1']);
  assert.deepEqual(ids('lefebre'), ['1']);
  assert.deepEqual(ids('Qiunn'), ['1']);
  assert.deepEqual(ids('smithjones'), ['2']);
  assert.deepEqual(ids('smith jones'), ['2']);
  assert.deepEqual(ids('alvares'), ['3']);
  assert.deepEqual(ids('trembley'), ['4']);
});

test('near misses are limited: short words and different names do not match', () => {
  assert.equal(closeToName('sam', 'Pam Lee'), false);
  assert.equal(closeToName('baker', 'Robin Tremblay'), false);
  assert.equal(editDistance('abcdef', 'uvwxyz', 2), 3);
});

test('exact, then resume, then spelling, each saying why', () => {
  const rows = searchPeople(
    [person('a', 'Marta Java'), person('b', 'Pat Lee'), person('c', 'Kim Jave')],
    'java',
    new Map([['b', new Set(['java'])]]),
  );
  assert.deepEqual(
    rows.map((r) => [r.person.id, r.why]),
    [
      ['a', 'profile'],
      ['b', 'resume'],
      ['c', 'spelling'],
    ],
  );
});

test('NOT leaves people out even when the resume matched', () => {
  assert.deepEqual(ids('NOT payroll'), ['3', '1', '4']);
  assert.deepEqual(ids('excel -payroll', { 2: ['excel'], 4: ['excel'] }), ['4']);
});

test('profile and resume words combine, and partial resume matches are not enough', () => {
  assert.deepEqual(ids('nurse triage', { 4: ['triage'], 1: ['triage'] }), ['4']);
  assert.deepEqual(ids('triage OR excel', { 1: ['excel'] }), ['1']);
});

test('NOT also leaves people out by their resume', () => {
  assert.ok(ids('-excel').includes('1'));
  assert.ok(!ids('-excel', { 1: ['excel'] }).includes('1'));
});

test('a Boolean search takes spelling as typed', () => {
  assert.deepEqual(ids('lefebre OR nobody'), []);
  assert.deepEqual(ids('"lefebre"'), []);
});

test('the ways people remember a name', () => {
  const names = [
    person('o', "Pat O'Brien"),
    person('m', 'Mary-Kate Olsen'),
    person('s', 'John Smith'),
  ];
  const find = (q: string) => searchPeople(names, q).map((h) => h.person.id);
  for (const q of ['obrien', "o'brien", 'O Brien']) assert.deepEqual(find(q), ['o'], q);
  for (const q of ['marykate', 'mary kate']) assert.deepEqual(find(q), ['m'], q);
  assert.deepEqual(find('Smith, John'), ['s']);
});

test('rows join orders in play only, and unknown never reads as none', () => {
  const list = [{ id: '1', fullName: 'A', email: 'a@x' }];
  const titles = new Map([['j1', 'Nurse']]);
  const app = (status: string, jobId = 'j1') => ({
    id: status,
    jobId,
    candidateProfileId: '1',
    status,
  });
  const [row] = buildPeople(
    list,
    [{ id: '1', city: 'Toronto', resumeId: 'r', parserStatus: 'FAILED' }],
    [app('INTERVIEW_SCHEDULED'), app('REJECTED'), app('APPLIED', 'closed')],
    titles,
  );
  assert.deepEqual(
    row!.orders!.map((o) => o.stage),
    ['INTERVIEW'],
  );
  assert.equal(row!.resume, 'unreadable');
  const [unknown] = buildPeople(list, null, null, titles);
  assert.equal(unknown!.orders, null);
  assert.equal(unknown!.resume, null);
});

test('marking keeps the text whole and treats search words literally', () => {
  const parts = markParts('C++ and Java, java.', ['java', 'c++']);
  assert.equal(parts.map((p) => p.text).join(''), 'C++ and Java, java.');
  assert.deepEqual(
    parts.filter((p) => p.hit).map((p) => p.text),
    ['C++', 'Java', 'java'],
  );
});

test('the bulk result says exactly what happened', () => {
  assert.equal(
    bulkAddText('Nurse', ['added', 'added', 'already']),
    'Added 2 people to Nurse. 1 was already on it.',
  );
  assert.equal(
    bulkAddText('Nurse', ['failed']),
    'Nobody was added to Nurse. 1 could not be added. Try again.',
  );
});
