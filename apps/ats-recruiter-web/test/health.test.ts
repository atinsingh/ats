import { test } from 'node:test';
import assert from 'node:assert/strict';
import { healthFailureMessage, percent, sections, sourceLabel, topEntries, type HealthReport } from '../src/lib/health/health.ts';

const base = (): HealthReport => ({
  generatedAt: '2026-11-30T12:00:00Z',
  size: { people: 200, resumes: 260, peopleAddedLast30Days: 12, resumesReceivedLast30Days: 20, resumesBySource: { IMPORT: 180, APPLY_LINK: 80 }, summary: 's' },
  readability: { peopleWithReadableResume: 190, peopleWithOnlyUnreadable: 6, peopleWithNoResume: 4, topFailureReasons: { 'No text (scanned PDF?)': 5 }, summary: 'r' },
  duplicates: { sameFileUnderSeveralPeople: 0, samePhoneDifferentNames: 0, resumesWithHighTrustSignal: 0, summary: 'd' },
  contactGaps: { peopleWithoutPhone: 0, summary: 'c' },
  privacy: { peoplePastRetention: 0, openRequests: 0, overdueRequests: 0, summary: 'p' },
});

test('percent handles an empty database', () => {
  assert.equal(percent(0, 0), '0%');
  assert.equal(percent(190, 200), '95%');
});

test('source codes read as words', () => {
  assert.equal(sourceLabel('IMPORT'), 'Bulk import');
  assert.equal(sourceLabel('SOME_NEW_SOURCE'), 'Some new source');
  assert.equal(sourceLabel(''), 'Unknown');
});

test('topEntries sorts largest first and caps the list', () => {
  assert.deepEqual(topEntries({ a: 1, b: 3, c: 2 }, 2), [['b', 3], ['c', 2]]);
  assert.deepEqual(topEntries(null), []);
});

test('a clean database is all ok or neutral', () => {
  const s = sections(base());
  assert.deepEqual(s.map((x) => x.id), ['size', 'readability', 'duplicates', 'contact', 'privacy']);
  assert.ok(s.every((x) => x.tone === 'ok' || x.tone === 'neutral'));
  assert.equal(s[1].figure, '95%');
  assert.ok(s[0].facts.some((f) => f.label === 'From bulk import' && f.value === '180'));
});

test('problems raise the tone of their section', () => {
  const r = base();
  r.readability.peopleWithReadableResume = 120;
  r.duplicates.resumesWithHighTrustSignal = 1;
  r.contactGaps.peopleWithoutPhone = 30;
  r.privacy.openRequests = 2;
  r.privacy.overdueRequests = 1;
  const tones = Object.fromEntries(sections(r).map((x) => [x.id, x.tone]));
  assert.deepEqual(tones, { size: 'neutral', readability: 'danger', duplicates: 'danger', contact: 'warning', privacy: 'danger' });
  assert.equal(sections(r)[3].figure, '85%');
});

test('failure messages', () => {
  assert.match(healthFailureMessage(403), /access/);
  assert.match(healthFailureMessage(0), /reached/);
  assert.match(healthFailureMessage(500), /could not be loaded/);
});
