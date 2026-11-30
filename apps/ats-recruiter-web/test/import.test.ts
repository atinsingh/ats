import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guessMapping, matchResume, parseCsv, toPeople } from '../src/lib/import/import.ts';

test('CSV handles quotes, commas and line breaks inside fields, and a byte order mark', () => {
  const rows = parseCsv('﻿Name,Notes\r\n"Lee, Sam","said ""hi""\nthen left"\r\n\r\nAna,ok\n');
  assert.deepEqual(rows, [
    ['Name', 'Notes'],
    ['Lee, Sam', 'said "hi"\nthen left'],
    ['Ana', 'ok'],
  ]);
});

test('semicolon exports are read too', () => {
  assert.deepEqual(parseCsv('Name;Email\nAna;ana@example.test'), [
    ['Name', 'Email'],
    ['Ana', 'ana@example.test'],
  ]);
});

test('common headers are guessed, each field once', () => {
  assert.deepEqual(
    guessMapping(['First Name', 'Last Name', 'E-mail Address', 'Mobile Phone', 'Job Title', 'City', 'State', 'Country', 'Resume File', 'Owner', 'Email 2']),
    ['firstName', 'lastName', 'email', 'phone', 'headline', 'city', 'region', 'country', 'resumeFile', null, null],
  );
  assert.deepEqual(guessMapping(['Candidate Name', 'Email']), ['fullName', 'email']);
});

test('rows become people; first and last names combine; rows without email or name are skipped', () => {
  const mapping = guessMapping(['First Name', 'Last Name', 'Email', 'City']);
  const { people, skipped } = toPeople(
    [
      ['Sam', 'Lee', ' SAM@Example.test ', 'Toronto'],
      ['No', 'Email', '', 'Ottawa'],
      ['', '', 'x@example.test', ''],
      ['Bad', 'Mail', 'nope', ''],
    ],
    mapping,
    [],
  );
  assert.equal(people.length, 1);
  assert.deepEqual(
    { name: people[0].fullName, email: people[0].email, city: people[0].city, line: people[0].line },
    { name: 'Sam Lee', email: 'sam@example.test', city: 'Toronto', line: 2 },
  );
  assert.deepEqual(skipped, [
    { line: 3, reason: 'No email' },
    { line: 4, reason: 'No name' },
    { line: 5, reason: '"nope" is not a valid email' },
  ]);
});

test('resumes match by named file, then email, then full name, and never by a guess', () => {
  const files = ['cvs/Sam_Lee_CV.pdf', 'cvs/ana@example.test.docx', 'cvs/John Smith.pdf', 'cvs/John Smith 2.pdf', 'notes.txt'];
  assert.equal(matchResume('Sam_Lee_CV.pdf', 'sam@example.test', 'Sam Lee', files), 'cvs/Sam_Lee_CV.pdf');
  assert.equal(matchResume('', 'ana@example.test', 'Ana Silva', files), 'cvs/ana@example.test.docx');
  assert.equal(matchResume('', 'sam@example.test', 'Sam Lee', files), 'cvs/Sam_Lee_CV.pdf');
  // Two files fit John Smith, so neither is chosen.
  assert.equal(matchResume('', 'john@example.test', 'John Smith', files), null);
  // A single first name is too loose to match on.
  assert.equal(matchResume('', 'cher@example.test', 'Sam', files), null);
});
