import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildCases, caveats, headline, type ProofJob, type ProofSummary } from '../src/lib/proof/proof.ts';

const jobs = new Map<string, ProofJob>([
  ['j1', { id: 'j1', title: 'Java developer', skills: ['Java', 'Kafka', 'java '], experienceMinYears: 5, publishedAt: '2026-03-01T00:00:00Z' }],
  ['j2', { id: 'j2', title: 'Forklift operator', skills: ['Forklift'] }],
  ['j3', { id: 'j3', title: 'Office help', skills: [] }],
]);

test('one case per job, dated when the order opened, with every person placed on it', () => {
  const { cases, skipped } = buildCases(
    [
      { jobId: 'j1', candidateProfileId: 'a', startDate: '2026-04-01' },
      { jobId: 'j1', candidateProfileId: 'b', startDate: '2026-04-15' },
      { jobId: 'j2', candidateProfileId: 'c', startDate: '2026-09-01' },
      { jobId: 'j3', candidateProfileId: 'd', startDate: '2026-05-01' },
      { jobId: 'gone', candidateProfileId: 'e', startDate: '2026-05-01' },
    ],
    jobs,
  );
  assert.deepEqual(cases.map((c) => c.label), ['Forklift operator', 'Java developer'], 'newest first');
  assert.equal(cases[1]!.asOf, '2026-03-01T00:00:00Z');
  assert.equal(cases[0]!.asOf, '2026-09-01T00:00:00Z', 'no publish date: the start date');
  assert.deepEqual(cases[1]!.requirements, { required: ['Java', 'Kafka'], niceToHave: [], minYears: 5 });
  assert.deepEqual(cases[1]!.placedCandidateIds, ['a', 'b']);
  assert.deepEqual(skipped.map((s) => s.jobId).sort(), ['gone', 'j3']);
});

const base: ProofSummary = {
  cases: 25, k: 10,
  fit: { hitsAtK: 18, hitRateAtK: 0.72, mrr: 0.5 },
  keyword: { hitsAtK: 6, hitRateAtK: 0.24, mrr: 0.1 },
  fitWins: 15, keywordWins: 3, ties: 2, casesWithNoPlacedInVault: 5,
};

test('the headline counts only orders whose hire was in the database', () => {
  assert.equal(
    headline(base),
    'Fit put the person you placed in its top 10 for 18 of 20 orders (90%); a newest-first keyword search did for 6 (30%).',
  );
  assert.match(headline({ ...base, casesWithNoPlacedInVault: 25 }), /nothing to compare/);
});

test('small samples and losses are said plainly', () => {
  const small = caveats({ ...base, cases: 4, casesWithNoPlacedInVault: 0, fit: { ...base.fit, hitsAtK: 1 }, keyword: { ...base.keyword, hitsAtK: 2 } });
  assert.ok(small.some((c) => c.includes('first look')));
  assert.ok(small.some((c) => c.includes('Keyword search did better')));
  assert.ok(caveats(base).some((c) => c.includes('5 orders were left out')));
});

test('a job republished after the hire is still tested as of the first start date', () => {
  const republished = new Map<string, ProofJob>([
    ['j9', { id: 'j9', title: 'Welder', skills: ['Welding'], publishedAt: '2026-11-20T09:00:00Z' }],
  ]);
  const { cases } = buildCases([{ jobId: 'j9', candidateProfileId: 'w', startDate: '2026-06-01' }], republished);
  assert.equal(cases[0]!.asOf, '2026-06-01T00:00:00Z', 'resumes added after the hire must not count');
});
