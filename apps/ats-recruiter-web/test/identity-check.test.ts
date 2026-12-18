import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canOfferIdentityCheck, identitySummary } from '../src/lib/checks/checks.ts';

const at = (d: string) => `2026-12-0${d}T12:00:00Z`;

test('identity check is offered once interviews start, before any offer', () => {
  assert.equal(canOfferIdentityCheck('SHORTLISTED'), false);
  assert.equal(canOfferIdentityCheck('INTERVIEW_SCHEDULED'), true);
  assert.equal(canOfferIdentityCheck('INTERVIEWED'), true);
  // After an offer the full background check flow takes over.
  assert.equal(canOfferIdentityCheck('OFFERED'), false);
});

test('summary reads the newest identity check and never phrases a decision', () => {
  assert.equal(identitySummary([]), null);
  assert.equal(identitySummary([{ kinds: ['CRIMINAL_CANADA'], status: 'COMPLETE', result: 'CLEAR', orderedAt: at('1') }]), null);

  const clear = identitySummary([
    { kinds: ['IDENTITY'], status: 'CANCELLED', result: null, orderedAt: at('1') },
    { kinds: ['IDENTITY'], status: 'COMPLETE', result: 'CLEAR', orderedAt: at('3') },
  ]);
  assert.deepEqual(clear, { text: 'Identity confirmed by the partner', tone: 'ok', active: true });

  const review = identitySummary([{ kinds: ['IDENTITY'], status: 'COMPLETE', result: 'REVIEW', orderedAt: at('2') }]);
  assert.equal(review?.tone, 'warning');
  assert.match(review!.text, /person to review/);

  const waiting = identitySummary([{ kinds: ['IDENTITY'], status: 'INVITED', result: null, orderedAt: at('2') }]);
  assert.equal(waiting?.text, 'Identity check: waiting for the candidate');
  assert.equal(waiting?.active, true);
});

test('a cancelled or expired identity check can be ordered again', () => {
  for (const status of ['CANCELLED', 'EXPIRED', 'ORDER_FAILED'] as const) {
    const s = identitySummary([{ kinds: ['IDENTITY'], status, result: null, orderedAt: at('2') }]);
    assert.equal(s?.active, false, status);
  }
});
