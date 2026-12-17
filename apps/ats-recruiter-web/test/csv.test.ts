import assert from 'node:assert/strict';
import { test } from 'node:test';
import { csvCell } from '../src/lib/applications/csv.ts';

test('csv cells quote commas and quotes', () => {
  assert.equal(csvCell('Toronto, ON'), '"Toronto, ON"');
  assert.equal(csvCell('Say "hi"'), '"Say ""hi"""');
  assert.equal(csvCell('plain'), 'plain');
});

test('csv cells neutralise formulas from applicant text', () => {
  assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.equal(csvCell('+1 555'), "'+1 555");
  assert.equal(csvCell('@cmd'), "'@cmd");
});
