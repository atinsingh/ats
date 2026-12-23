import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cleanResponse,
  replyByText,
  safeZone,
  waitingCount,
  type ShortlistView,
} from '../src/lib/shortlist/shortlist.ts';

const ID = '1b4e28ba-2fa1-11d2-883f-0016d3cca427';

test('only a known decision on a well-formed id is forwarded', () => {
  assert.deepEqual(
    cleanResponse({ submittalId: ID, decision: 'PASS', note: '  too junior ', extra: 'x' }),
    {
      submittalId: ID,
      decision: 'PASS',
      reason: null,
      note: 'too junior',
      availability: null,
    },
  );
  const reason = (decision: string, r: unknown) =>
    cleanResponse({ submittalId: ID, decision, reason: r })?.reason;
  assert.equal(reason('PASS', 'PAY'), 'PAY');
  assert.equal(reason('PASS', 'AGE'), null);
  assert.equal(reason('INTERVIEW', 'PAY'), null);
  assert.equal(
    cleanResponse({ submittalId: ID, decision: 'MORE_INFO', note: 'Rate?' })?.decision,
    'MORE_INFO',
  );
  assert.equal(cleanResponse({ submittalId: ID, decision: 'HIRE' }), null);
  assert.equal(cleanResponse({ submittalId: '../x', decision: 'PASS' }), null);
  assert.equal(cleanResponse(null), null);
});

test('counts the people still waiting on the client', () => {
  const view: ShortlistView = {
    contactName: 'Dana',
    jobId: 'j',
    expiresAt: '2026-12-20T00:00:00Z',
    replyBy: '2026-12-16T23:59:59Z',
    firmName: null,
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

test('interview times go only with an interview, trimmed and capped', () => {
  // IATS-271
  const times = (decision: string, availability: unknown) =>
    cleanResponse({ submittalId: ID, decision, availability })?.availability;
  assert.equal(times('INTERVIEW', '  Tue or Wed after 2pm '), 'Tue or Wed after 2pm');
  assert.equal(times('INTERVIEW', 'x'.repeat(400))?.length, 280);
  assert.equal(times('INTERVIEW', '   '), null);
  assert.equal(times('PASS', 'Tuesday'), null);
  assert.equal(times('INTERVIEW', 42), null);
});

test('the reply-by line is shown only while someone is still waiting', () => {
  const view: ShortlistView = {
    contactName: 'Dana',
    jobId: 'j',
    expiresAt: '2026-12-30T00:00:00Z',
    replyBy: '2026-12-24T23:59:59Z',
    firmName: 'Harbour Staffing',
    open: true,
    people: [
      { submittalId: 'a', name: 'D. C.', summary: null, status: 'WAITING', canAnswer: true },
    ],
  };
  assert.equal(replyByText(view), 'Please reply by end of Thursday 24 December (UTC)');
  // The end of the day where the recruiter set it: 23:59 in Toronto is the 25th in UTC.
  assert.equal(
    replyByText({ ...view, replyBy: '2026-12-25T04:59:00Z', replyByZone: 'America/Toronto' }),
    'Please reply by end of Thursday 24 December (EST)',
  );
  // A zone the portal cannot read falls back to UTC instead of breaking the page.
  assert.equal(
    replyByText({ ...view, replyByZone: 'Not/AZone' }),
    'Please reply by end of Thursday 24 December (UTC)',
  );
  assert.equal(safeZone('Mars/Olympus'), 'UTC');
  assert.equal(replyByText({ ...view, people: [] }), null);
  assert.equal(replyByText({ ...view, open: false }), null);
  assert.equal(replyByText({ ...view, replyBy: undefined }), null);
});
