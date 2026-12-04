import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanResponse, waitingCount, type ShortlistView } from '../src/lib/shortlist/shortlist.ts';

const ID = '1b4e28ba-2fa1-11d2-883f-0016d3cca427';

test('only a known decision on a well-formed id is forwarded', () => {
  assert.deepEqual(cleanResponse({ submittalId: ID, decision: 'PASS', note: '  too junior ', extra: 'x' }), {
    submittalId: ID,
    decision: 'PASS',
    note: 'too junior',
  });
  assert.equal(cleanResponse({ submittalId: ID, decision: 'HIRE' }), null);
  assert.equal(cleanResponse({ submittalId: '../x', decision: 'PASS' }), null);
  assert.equal(cleanResponse(null), null);
});

test('counts the people still waiting on the client', () => {
  const view: ShortlistView = {
    contactName: 'Dana',
    jobId: 'j',
    expiresAt: '2026-12-20T00:00:00Z',
    open: true,
    people: [
      { submittalId: 'a', name: 'A', summary: null, status: 'WAITING', canAnswer: true },
      { submittalId: 'b', name: 'B', summary: null, status: 'INTERVIEW', canAnswer: false },
    ],
  };
  assert.equal(waitingCount(view), 1);
});
