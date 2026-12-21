import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanResponse, waitingCount, type ShortlistView } from '../src/lib/shortlist/shortlist.ts';

const ID = '1b4e28ba-2fa1-11d2-883f-0016d3cca427';

test('only a known decision on a well-formed id is forwarded', () => {
  assert.deepEqual(cleanResponse({ submittalId: ID, decision: 'PASS', note: '  too junior ', extra: 'x' }), {
    submittalId: ID,
    decision: 'PASS',
    reason: null,
    note: 'too junior',
  });
  const reason = (decision: string, r: unknown) => cleanResponse({ submittalId: ID, decision, reason: r })?.reason;
  assert.equal(reason('PASS', 'PAY'), 'PAY');
  assert.equal(reason('PASS', 'AGE'), null);
  assert.equal(reason('INTERVIEW', 'PAY'), null);
  assert.equal(cleanResponse({ submittalId: ID, decision: 'MORE_INFO', note: 'Rate?' })?.decision, 'MORE_INFO');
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
      // Answered, and still inside the window to change it: not waiting.
      { submittalId: 'c', name: 'C', summary: null, status: 'PASSED', canAnswer: true },
    ],
  };
  assert.equal(waitingCount(view), 1);
});
