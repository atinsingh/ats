import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Placement } from '../src/lib/placements/placements.ts';
import {
  MIN_FIT,
  matchText,
  orderFitRequests,
  redeployable,
  redeployMatches,
} from '../src/lib/placements/redeploy.ts';
import type { FitResult } from '../src/lib/vault/vault.ts';

const today = '2026-12-04';
const base: Placement = {
  id: 'p1',
  contractor: 'Lena M.',
  client: 'Woodgrove',
  role: 'Data Analyst',
  start: '2025-01-01',
  end: '2026-12-20',
  bill: 80,
  pay: 60,
  extension: 'none',
  candidateProfileId: 'c1',
  jobId: 'j-now',
};
const fit = (id: string, score: number, extra: Partial<FitResult> = {}): FitResult => ({
  candidateProfileId: id,
  fullName: id,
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

test('only contractors ending soon without an extension in play are redeployable', () => {
  const rows: Placement[] = [
    base,
    { ...base, id: 'agreed', extension: 'agreed' },
    { ...base, id: 'asked', extension: 'asked' },
    { ...base, id: 'later', end: '2027-06-01' },
    { ...base, id: 'sample', candidateProfileId: undefined },
  ];
  assert.deepEqual(redeployable(rows, today).map((p) => p.id), ['p1']);
});

test('orders without skills are not scored', () => {
  const reqs = orderFitRequests([base], [
    { id: 'a', title: 'A', skills: ['SQL'] },
    { id: 'b', title: 'B', skills: [] },
  ]);
  assert.equal(reqs.length, 1);
  assert.deepEqual(reqs[0]!.body.candidateIds, ['c1']);
  assert.deepEqual(reqs[0]!.body.requirements?.required, ['SQL']);
});

test('matches skip the current job and weak fits, best first, at most three', () => {
  const answers = [
    { order: { id: 'j-now', title: 'Current' }, fits: [fit('c1', 99)] },
    { order: { id: 'a', title: 'Analyst' }, fits: [fit('c1', 70)] },
    { order: { id: 'b', title: 'BI Dev' }, fits: [fit('c1', 85, { missingRequired: ['dbt'] })] },
    { order: { id: 'c', title: 'Clerk' }, fits: [fit('c1', MIN_FIT - 1)] },
    { order: { id: 'd', title: 'DBA' }, fits: [fit('c1', 60)] },
    { order: { id: 'e', title: 'Eng' }, fits: [fit('c1', 50)] },
  ];
  const m = redeployMatches([base], answers).get('p1')!;
  assert.deepEqual(m.map((x) => x.jobId), ['b', 'a', 'd']);
  assert.deepEqual(m[0]!.missing, ['dbt']);
});

test('an unmeasured fit is never a match', () => {
  const answers = [
    {
      order: { id: 'a', title: 'A' },
      fits: [fit('c1', 90, { missingInformation: ['Fit not measured: the job lists no skills'] })],
    },
  ];
  assert.deepEqual(redeployMatches([base], answers).get('p1'), []);
});

test('match text', () => {
  assert.equal(matchText(undefined), '');
  assert.match(matchText([]), /No open order fits/);
  assert.equal(matchText([{ jobId: 'a', title: 'A', score: 80, missing: [] }]), 'Fits an open order');
});
