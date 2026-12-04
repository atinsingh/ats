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

test('outcomes read as one plain sentence, and say nothing before anyone concludes', async () => {
  const { outcomesText } = await import('../src/lib/trust/review.ts');
  assert.equal(outcomesText({ waiting: 4, concerns: 0, cleared: 0, seenWithoutOutcome: 2 }), null);
  assert.equal(
    outcomesText({ waiting: 1, concerns: 3, cleared: 9, seenWithoutOutcome: 0 }),
    'Of 12 people your team concluded on, 3 were real concerns (25%) and 9 looked fine.',
  );
  assert.equal(
    outcomesText({ waiting: 0, concerns: 1, cleared: 0, seenWithoutOutcome: 0 }),
    'Of 1 person your team concluded on, 1 was a real concern (100%) and 0 looked fine.',
  );
});
