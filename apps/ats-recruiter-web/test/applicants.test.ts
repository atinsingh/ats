import assert from 'node:assert/strict';
import { test } from 'node:test';

import { applicantsFitRequest, fitLine, fitsById, sortApplicants } from '../src/lib/applicants/applicants.ts';
import type { FitResult } from '../src/lib/vault/vault.ts';

const fit = (id: string, score: number, missing: string[] = []): FitResult => ({
  candidateProfileId: id,
  fullName: id,
  score,
  confidence: 'MEDIUM',
  matched: [],
  missingRequired: missing,
  missingNiceToHave: [],
  years: 'UNKNOWN',
  missingInformation: [],
  trustLevel: 'NONE_FOUND',
});

test('the fit request uses the job skills once each and each applicant once', () => {
  const req = applicantsFitRequest(['Java', ' java ', 'Kafka', ''], 5, [
    { candidateProfileId: 'a', appliedAt: '2026-12-01T00:00:00Z' },
    { candidateProfileId: 'a', appliedAt: '2026-12-02T00:00:00Z' },
    { candidateProfileId: 'b', appliedAt: '2026-12-02T00:00:00Z' },
  ]);
  assert.deepEqual(req, {
    candidateIds: ['a', 'b'],
    requirements: { required: ['Java', 'Kafka'], niceToHave: [], minYears: 5 },
  });
});

test('no skills still asks for names and Trust; no applicants asks for nothing', () => {
  assert.deepEqual(applicantsFitRequest([], 3, [{ candidateProfileId: 'a', appliedAt: 'x' }]), {
    candidateIds: ['a'],
    requirements: null,
  });
  assert.equal(applicantsFitRequest(['Java'], 3, []), null);
});

test('an unmeasured answer gives no fit line and sorts with the unscored', () => {
  const unmeasured = { ...fit('a', 0), missingInformation: ['Fit not measured: the job lists no skills.'] };
  assert.equal(fitLine(unmeasured), null);
  const apps = [
    { candidateProfileId: 'a', appliedAt: '2026-12-01T00:00:00Z' },
    { candidateProfileId: 'b', appliedAt: '2026-11-01T00:00:00Z' },
  ];
  assert.deepEqual(sortApplicants(apps, fitsById([unmeasured, fit('b', 10)]), 'fit').map((x) => x.candidateProfileId), ['b', 'a']);
});

test('sorting by fit keeps everyone and puts unscored people last', () => {
  const apps = [
    { candidateProfileId: 'none', appliedAt: '2026-12-03T00:00:00Z' },
    { candidateProfileId: 'low', appliedAt: '2026-12-01T00:00:00Z' },
    { candidateProfileId: 'high', appliedAt: '2026-11-01T00:00:00Z' },
  ];
  const fits = fitsById([fit('low', 20), fit('high', 90)]);
  assert.deepEqual(sortApplicants(apps, fits, 'fit').map((a) => a.candidateProfileId), ['high', 'low', 'none']);
  assert.deepEqual(sortApplicants(apps, fits, 'newest').map((a) => a.candidateProfileId), ['none', 'low', 'high']);
});

test('the card line names the score, confidence and the first missing must-haves', () => {
  assert.equal(fitLine(fit('a', 67, ['kafka', 'aws', 'docker'])), 'Fit 67 · Medium confidence · missing kafka, aws…');
  assert.equal(fitLine(undefined), null);
});
