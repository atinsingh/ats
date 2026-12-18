import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linkState, shortlistGroups, shortlistUrl, type LinkSummary } from '../src/lib/shortlists/shortlists.ts';

const names = {
  candidates: new Map([['p1', 'Priya S.'], ['p2', 'Sam L.']]),
  jobs: new Map([['j1', 'Java developer']]),
  clients: new Map([['c1', 'Harbourline']]),
};

test('people with the client are grouped by order and client; others are left out', () => {
  const groups = shortlistGroups(
    [
      { id: 's1', candidateProfileId: 'p1', jobId: 'j1', clientId: 'c1', status: 'CLIENT_REVIEWING' },
      { id: 's2', candidateProfileId: 'p2', jobId: 'j1', clientId: 'c1', status: 'INTERVIEW' },
      { id: 's3', candidateProfileId: 'p2', jobId: 'j1', clientId: 'c1', status: 'AWAITING_APPROVAL' },
      { id: 's4', candidateProfileId: 'gone', jobId: 'j1', clientId: 'c1', status: 'CLIENT_REVIEWING' },
      { id: 's5', candidateProfileId: 'p1', jobId: 'j1', clientId: null, status: 'CLIENT_REVIEWING' },
    ],
    names,
  );
  assert.equal(groups.length, 1);
  assert.equal(groups[0]!.clientName, 'Harbourline');
  assert.deepEqual(groups[0]!.people.map((p) => p.submittalId), ['s1', 's2']);
});

test('the link points at the portal', () => {
  assert.equal(shortlistUrl('https://jobs.example.test/', 'abc'), 'https://jobs.example.test/shortlist/abc');
});

const base: LinkSummary = {
  id: 'l', jobId: 'j', clientId: 'c', contactName: 'Dana', createdAt: '', expiresAt: '', open: true,
  firstViewedAt: null, lastResponseAt: null, people: 3, waiting: 2, quiet: false,
};

test('a quiet client is called out with who to chase', () => {
  assert.deepEqual(linkState({ ...base, quiet: true }), { text: 'Not opened in 3+ days. Chase Dana.', tone: 'warning' });
  assert.equal(linkState({ ...base, quiet: true, firstViewedAt: 'x' }).tone, 'warning');
  assert.equal(linkState({ ...base, waiting: 0 }).text, 'All answered');
  assert.equal(linkState({ ...base, open: false }).text, 'Closed');
});
