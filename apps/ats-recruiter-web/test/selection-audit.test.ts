import assert from 'node:assert/strict';
import { test } from 'node:test';

import { auditRows, csvCell, fitBand, reachedInterview, toCsv } from '../src/lib/reports/selection-audit.ts';
import type { FitResult } from '../src/lib/vault/vault.ts';

const fit = (id: string, score: number, extra: Partial<FitResult> = {}): FitResult => ({
  candidateProfileId: id,
  fullName: 'Never exported',
  score,
  confidence: 'HIGH',
  matched: [],
  missingRequired: [],
  missingNiceToHave: [],
  years: 'MET',
  missingInformation: [],
  trustLevel: null,
  ...extra,
});

test('bands', () => {
  assert.equal(fitBand(null), 'not scored');
  assert.equal(fitBand(80), '80-100');
  assert.equal(fitBand(79), '60-79');
  assert.equal(fitBand(40), '40-59');
  assert.equal(fitBand(0), '0-39');
});

test('one row per application, no names, outcome decided by a person', () => {
  const rows = auditRows(
    [{ id: 'j1', title: 'Java Dev' }],
    [
      { id: 'a2', jobId: 'j1', candidateProfileId: 'c2', status: 'REJECTED', appliedAt: '2026-11-02T10:00:00Z' },
      { id: 'a1', jobId: 'j1', candidateProfileId: 'c1', status: 'HIRED', appliedAt: '2026-11-01T10:00:00Z', source: 'indeed' },
      { id: 'a3', jobId: 'j1', candidateProfileId: 'c3', status: 'SCREENING', appliedAt: '2026-11-03T10:00:00Z' },
    ],
    new Map([['j1', new Map([['c1', fit('c1', 85)], ['c2', fit('c2', 30, { confidence: 'LOW' })]])]]),
  );
  assert.deepEqual(rows[0], ['j1', 'Java Dev', 'a1', 'c1', '2026-11-01', 'indeed', '85', '80-100', 'HIGH', 'yes', 'HIRED', 'hired']);
  assert.deepEqual(rows[1]!.slice(6), ['30', '0-39', 'LOW', 'unknown', 'REJECTED', 'not selected']);
  assert.deepEqual(rows[2]!.slice(6), ['', 'not scored', '', 'no', 'SCREENING', 'open']);
  assert.ok(!toCsv(rows).includes('Never exported'));
});

test('an unmeasured fit is not scored', () => {
  const rows = auditRows(
    [],
    [{ id: 'a', jobId: 'j', candidateProfileId: 'c', status: 'APPLIED', appliedAt: '2026-11-01' }],
    new Map([['j', new Map([['c', fit('c', 0, { missingInformation: ['Fit not measured: no skills'] })]])]]),
  );
  assert.equal(rows[0]![7], 'not scored');
});

test('csv cells are quoted and formula-safe', () => {
  assert.equal(csvCell('plain'), 'plain');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.equal(csvCell('-1'), "'-1");
  assert.match(toCsv([]), /^job_id,job_title,/);
});

test('a closed application never claims the person was not interviewed', () => {
  assert.equal(reachedInterview('INTERVIEWED'), 'yes');
  assert.equal(reachedInterview('HIRED'), 'yes');
  assert.equal(reachedInterview('SCREENING'), 'no');
  for (const closed of ['REJECTED', 'WITHDRAWN', 'EXPIRED']) assert.equal(reachedInterview(closed), 'unknown');
});
