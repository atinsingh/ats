import assert from 'node:assert/strict';
import { test } from 'node:test';

import { levelText, reviewFailureMessage, signalText } from '../src/lib/trust/review.ts';

test('signals read as plain words and unknown codes are still shown', () => {
  assert.equal(signalText('SIMILAR_RESUME_TEXT'), 'Resume text mostly copied from someone else');
  assert.equal(signalText('NEW_KIND'), 'new kind');
});

test('levels are nudges, not verdicts', () => {
  assert.deepEqual(levelText('HIGH'), { label: 'Look closely', tone: 'danger' });
  assert.deepEqual(levelText('MEDIUM'), { label: 'Check', tone: 'warning' });
});

test('failure messages', () => {
  assert.match(reviewFailureMessage(403), /signed out/);
  assert.match(reviewFailureMessage(500), /could not be loaded/);
});
