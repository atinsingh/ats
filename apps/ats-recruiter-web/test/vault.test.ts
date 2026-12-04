import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addSkill,
  canRank,
  initialSkills,
  rankFailureMessage,
  toRequirements,
  trustText,
  yearsText,
} from '../src/lib/vault/vault.ts';

test('job skills start as must-haves, without blanks or repeats', () => {
  assert.deepEqual(initialSkills(['Java', ' java ', '', 'Kafka']), [
    { skill: 'Java', choice: 'must' },
    { skill: 'Kafka', choice: 'must' },
  ]);
  assert.deepEqual(initialSkills(undefined), []);
});

test('adding a skill ignores repeats and very long text', () => {
  const rows = initialSkills(['Java']);
  assert.equal(addSkill(rows, 'JAVA').length, 1);
  assert.equal(addSkill(rows, 'x'.repeat(65)).length, 1);
  assert.deepEqual(addSkill(rows, ' AWS '), [...rows, { skill: 'AWS', choice: 'must' }]);
});

test('requirements split must and nice, drop off, and read years', () => {
  const req = toRequirements(
    [
      { skill: 'Java', choice: 'must' },
      { skill: 'AWS', choice: 'nice' },
      { skill: 'Cobol', choice: 'off' },
    ],
    '5',
  );
  assert.deepEqual(req, { required: ['Java'], niceToHave: ['AWS'], minYears: 5 });
  assert.equal(toRequirements([], 'abc').minYears, null);
  assert.equal(toRequirements([], '').minYears, null);
  assert.equal(canRank(req), true);
  assert.equal(canRank(toRequirements([{ skill: 'Java', choice: 'off' }], '')), false);
});

test('labels are plain words', () => {
  assert.equal(yearsText('MET', 5), 'Has 5+ years');
  assert.equal(yearsText('NOT_MET', 5), 'Fewer than 5 years');
  assert.equal(yearsText('NOT_ASKED', null), null);
  assert.deepEqual(trustText('HIGH'), { label: 'Trust: look closely', tone: 'danger' });
  assert.equal(trustText(null).label, 'Trust: not checked');
  assert.equal(rankFailureMessage(422), 'Pick at least one skill (up to 40).');
});
