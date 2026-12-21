import assert from 'node:assert/strict';
import { test } from 'node:test';

import { boardCells, coverageText, scanText } from '../src/lib/vault/board.ts';
import type { FitResult } from '../src/lib/vault/vault.ts';

const result: FitResult = {
  candidateProfileId: 'p1',
  fullName: 'Quinn Lefebvre',
  score: 82,
  confidence: 'HIGH',
  matched: [{ skill: 'java', required: true, matched: true, evidence: ' Used Java every day. ' }],
  missingRequired: ['aws'],
  missingNiceToHave: ['docker'],
  years: 'MET',
  missingInformation: [],
  trustLevel: 'NONE_FOUND',
};

test('cells follow the order asked and match the service lower-case skills', () => {
  const cells = boardCells(
    { required: ['AWS', 'Java', 'Kafka'], niceToHave: ['Docker'], minYears: 5 },
    result,
  );
  assert.deepEqual(
    cells.map((c) => [c.skill, c.required, c.state, c.evidence]),
    [
      ['AWS', true, 'missing', null],
      ['Java', true, 'found', 'Used Java every day.'],
      // The service said nothing about Kafka, so the board does not claim it is missing.
      ['Kafka', true, 'unknown', null],
      ['Docker', false, 'missing', null],
    ],
  );
});

test('a note from the parser is never passed off as a resume line', () => {
  const listed = {
    ...result,
    matched: [{ ...result.matched[0]!, evidence: 'Listed in parsed skills: java' }],
  };
  const [cell] = boardCells({ required: ['Java'], niceToHave: [], minYears: null }, listed);
  assert.equal(cell!.state, 'found');
  assert.equal(cell!.evidence, null);
});

test('coverage talks about the resume and counts must-haves only', () => {
  const req = { required: ['Java', 'AWS'], niceToHave: ['Docker'], minYears: null };
  assert.equal(coverageText(boardCells(req, result)), 'Resume shows 1 of 2 must-haves');
  assert.equal(
    coverageText(boardCells({ ...req, required: ['Java'] }, result)),
    'Resume shows the must-have',
  );
  assert.equal(coverageText(boardCells({ ...req, required: [] }, result)), null);
});

test('scan time is readable at both ends', () => {
  assert.equal(scanText(1, 40), '1 person checked in under 0.1 seconds');
  assert.equal(scanText(12040, 1234), '12,040 people checked in 1.2 seconds');
});
