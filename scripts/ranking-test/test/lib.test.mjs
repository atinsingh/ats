import assert from 'node:assert/strict';
import { test } from 'node:test';
import { batches, buildCases, casesFromFile, merge, renderMarkdown, verdict } from '../lib.mjs';

const job = (id, extra = {}) => ({ id, title: `Order ${id}`, skills: ['Java', 'Kafka'], publishedAt: '2025-01-01T00:00:00Z', ...extra });

test('groups placements by order and dates each case', () => {
  const placements = [
    { jobId: 'j1', candidateProfileId: 'c1', createdAt: '2025-03-01T00:00:00Z' },
    { jobId: 'j1', candidateProfileId: 'c2', createdAt: '2025-04-01T00:00:00Z' },
    { jobId: 'j1', candidateProfileId: 'c1', createdAt: '2025-04-02T00:00:00Z' },
    { jobId: 'j2', candidateProfileId: 'c3', createdAt: '2025-05-01T00:00:00Z' },
    { jobId: 'j3', candidateProfileId: 'c4', createdAt: '2025-05-01T00:00:00Z' },
    { jobId: 'j4', candidateProfileId: 'c5', createdAt: '2025-05-01T00:00:00Z' },
  ];
  const jobs = new Map([['j1', job('j1')], ['j2', job('j2', { skills: [] })], ['j4', job('j4', { publishedAt: null })]]);

  const placed = buildCases(placements, jobs, 'placed');
  assert.equal(placed.cases.length, 2);
  assert.deepEqual(placed.cases[0].placedCandidateIds, ['c1', 'c2']);
  assert.equal(placed.cases[0].asOf, '2025-04-02T00:00:00Z');
  assert.deepEqual(placed.cases[0].requirements.required, ['Java', 'Kafka']);
  assert.deepEqual(placed.skipped.map((s) => s.reason), ['order has no skills listed', 'order not found']);

  const opened = buildCases(placements, jobs, 'opened');
  assert.equal(opened.cases[0].asOf, '2025-01-01T00:00:00Z');
  assert.equal(opened.cases.length, 1);
  assert.ok(opened.skipped.some((s) => s.reason.includes('never published')));
  assert.throws(() => buildCases([], jobs, 'later'));
});

test('cases file is validated', () => {
  assert.equal(casesFromFile({ cases: [{ requirements: { required: ['x'] }, placedCandidateIds: ['c'] }] })[0].label, 'Case 1');
  assert.throws(() => casesFromFile([{ requirements: {}, placedCandidateIds: [] }]));
  assert.throws(() => casesFromFile({}));
});

test('batches split at the server limit', () => {
  assert.deepEqual(batches([1, 2, 3, 4, 5], 2).map((b) => b.length), [2, 2, 1]);
});

const result = (fit, kw, winner, inVault = true) => ({
  label: 'Order | x', vaultSize: 50, keywordMatches: 9, bestFitRank: fit, bestKeywordRank: kw, winner,
  placed: [{ inVaultAtTime: inVault }],
});

test('merging batches recomputes the summary across all cases', () => {
  const m = merge([{ cases: [result(1, 4, 'FIT'), result(null, 2, 'KEYWORD')] }, { cases: [result(null, null, 'NEITHER', false)] }], 2);
  assert.equal(m.summary.cases, 3);
  assert.equal(m.summary.fit.hitsAtK, 1);
  assert.equal(m.summary.keyword.hitsAtK, 1);
  assert.equal(m.summary.fit.mrr, 0.333);
  assert.equal(m.summary.keyword.mrr, 0.25);
  assert.equal(m.summary.fitWins, 1);
  assert.equal(m.summary.keywordWins, 1);
  assert.equal(m.summary.casesWithNoPlacedInVault, 1);
});

test('the verdict needs enough orders and both measures to agree', () => {
  const base = { cases: 30, casesWithNoPlacedInVault: 0, k: 10 };
  assert.match(verdict({ ...base, cases: 5, fit: {}, keyword: {} }), /Not enough evidence/);
  assert.match(verdict({ ...base, fit: { hitRateAtK: 0.6, mrr: 0.4 }, keyword: { hitRateAtK: 0.3, mrr: 0.2 } }), /^Fit beats/);
  assert.match(verdict({ ...base, fit: { hitRateAtK: 0.2, mrr: 0.1 }, keyword: { hitRateAtK: 0.3, mrr: 0.2 } }), /^Keyword search beats/);
  assert.match(verdict({ ...base, fit: { hitRateAtK: 0.6, mrr: 0.1 }, keyword: { hitRateAtK: 0.3, mrr: 0.2 } }), /^Mixed/);
});

test('the report holds titles and ranks only, with table cells kept safe', () => {
  const m = merge([{ cases: [result(1, 4, 'FIT')] }], 10);
  const md = renderMarkdown(m, [{ jobId: 'j9', reason: 'order not found' }], { ranAt: 'now', asOfMode: 'placed', source: 'test' });
  assert.match(md, /\| Order {3}x \| 50 \| 9 \| 1 \| 4 \| FIT \|/);
  assert.match(md, /Skipped orders/);
  assert.match(md, /not advice about any person/);
  assert.doesNotMatch(md, /inVaultAtTime|candidateProfileId/);
});
