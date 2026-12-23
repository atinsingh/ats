import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { ErasureReviewItem } from '@jobocate/api-sdk';

import {
  NOT_ADMIN,
  actionErrorText,
  erasureLine,
  needsConfirm,
  parseCount,
  reasonText,
  reviewState,
  sortReview,
} from '../src/lib/mail/erasure-review.ts';

const row = (over: Partial<ErasureReviewItem>): ErasureReviewItem => ({
  id: 'r1',
  route: 'FORWARDING',
  fromAddress: 'dana@client.test',
  subject: 'Re: candidate',
  bodyText: 'text',
  receivedAt: '2026-12-01T10:00:00Z',
  reason: 'name_only',
  ...over,
});

test('every reason is explained in plain words', () => {
  assert.equal(reasonText('name_only'), 'Names someone who asked to be erased, by name only');
  assert.equal(reasonText('weak_name'), 'Short or single-word name: check by hand');
  assert.match(reasonText('excluded_address'), /your own domain or a client contact/);
  assert.match(reasonText('bulk_delete'), /redacted, not deleted, until you confirm/);
  assert.equal(reasonText('something_new'), 'Check this message by hand');
});

test('page state: rows oldest first, 403 means administrators only, anything else is an error', () => {
  const state = reviewState(200, [
    row({ id: 'new', receivedAt: '2026-12-05T00:00:00Z' }),
    row({ id: 'old', receivedAt: '2026-11-01T00:00:00Z' }),
  ]);
  assert.equal(state.kind, 'rows');
  assert.deepEqual(state.kind === 'rows' ? state.rows.map((r) => r.id) : [], ['old', 'new']);
  assert.deepEqual(reviewState(403, null), { kind: 'forbidden' });
  assert.deepEqual(reviewState(500, null), { kind: 'error' });
  assert.deepEqual(reviewState(200, { not: 'a list' }), { kind: 'error' });
  assert.equal(NOT_ADMIN, 'Only an administrator can review these.');
  assert.deepEqual(sortReview([]), []);
});

test('Today count: live only, null on 403, 404, errors or a malformed body', () => {
  assert.equal(parseCount(200, { count: 3 }), 3);
  assert.equal(parseCount(200, { count: 0 }), 0);
  assert.equal(parseCount(403, { count: 3 }), null);
  assert.equal(parseCount(404, null), null);
  assert.equal(parseCount(200, { count: '3' }), null);
  assert.equal(parseCount(200, { count: -1 }), null);
  assert.equal(erasureLine(null), null);
  assert.equal(erasureLine(0), null);
  assert.equal(erasureLine(1)!.title, '1 message to check after an erasure');
  assert.equal(erasureLine(4)!.title, '4 messages to check after an erasure');
  assert.equal(erasureLine(4)!.href, '/recruiter/settings/erasure-review');
});

test('delete asks first; errors read plainly', () => {
  assert.equal(needsConfirm('delete'), true);
  assert.equal(needsConfirm('redact'), false);
  assert.equal(needsConfirm('dismiss'), false);
  assert.equal(actionErrorText(403), NOT_ADMIN);
  assert.match(actionErrorText(404), /already dealt with/);
  assert.match(actionErrorText(500), /Try again/);
});
