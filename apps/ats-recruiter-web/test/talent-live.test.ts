import assert from 'node:assert/strict';
import { test } from 'node:test';

import { jobDetail } from '../src/lib/jobs/pick.ts';
import { availabilityText, jobToParts } from '../src/lib/talent/live.ts';

test("a job's title, skills and place become its must-haves", () => {
  const parts = jobToParts({
    title: 'Senior Java Developer',
    skills: ['Spring Boot', ' Kafka ', '', 'AWS', 'Docker', 'SQL', 'React', 'Go'],
    locationCity: 'Toronto',
    locationRegion: 'ON',
  });
  assert.deepEqual(parts.titles, ['senior java developer', 'java developer']);
  assert.deepEqual(parts.skills[0], ['spring boot']);
  assert.deepEqual(parts.skills[1], ['kafka']);
  assert.equal(parts.skills.length, 6);
  assert.deepEqual(parts.locations, ['Toronto, ON']);
});

test('a job is told apart by client, place and opening date, leaving out what is unknown', () => {
  const job = { id: '1', title: 'Data Analyst', location: 'Remote', status: 'PUBLISHED' as const };
  assert.equal(
    jobDetail({ ...job, publishedAt: '2026-12-12T15:00:00Z' }, 'Northwind'),
    'Northwind, Remote, opened Dec 12, 2026',
  );
  assert.equal(jobDetail(job), 'Remote');
  assert.equal(jobDetail({ ...job, status: 'CLOSED' }), 'closed, Remote');
});

test('availability is shown as the person stated it, never guessed', () => {
  assert.equal(availabilityText('IMMEDIATE'), 'Now');
  assert.equal(availabilityText('TWO_WEEKS'), 'In two weeks');
  assert.equal(availabilityText('PASSIVE'), 'Not looking');
  assert.equal(availabilityText(null), 'Not stated');
  assert.equal(availabilityText('SOMETHING_NEW'), 'Not stated');
});
