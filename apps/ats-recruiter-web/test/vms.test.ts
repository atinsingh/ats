import assert from 'node:assert/strict';
import { test } from 'node:test';

import { dueText, orderFromForm, orderTone, slotsText } from '../src/lib/vms/vms.ts';

const now = new Date('2026-12-04T12:00:00Z');

test('due text', () => {
  assert.equal(dueText(null, now), 'No due date');
  assert.equal(dueText('2026-12-04T11:00:00Z', now), 'Past due');
  assert.equal(dueText('2026-12-04T12:30:00Z', now), 'Due within the hour');
  assert.equal(dueText('2026-12-04T13:00:00Z', now), 'Due in 1 hour');
  assert.equal(dueText('2026-12-05T11:00:00Z', now), 'Due in 23 hours');
  assert.equal(dueText('2026-12-09T12:00:00Z', now), 'Due in 5 days');
});

test('slots and tone', () => {
  assert.equal(slotsText({ submitted: 1, submittalLimit: 3, slotsLeft: 2 }), '1 of 3 submitted');
  assert.equal(slotsText({ submitted: 4, submittalLimit: null, slotsLeft: null }), '4 submitted, no limit');
  assert.equal(orderTone({ status: 'OPEN', pastDue: false, dueSoon: false, slotsLeft: 0 }), 'danger');
  assert.equal(orderTone({ status: 'OPEN', pastDue: false, dueSoon: true, slotsLeft: 1 }), 'warning');
  assert.equal(orderTone({ status: 'OPEN', pastDue: false, dueSoon: false, slotsLeft: null }), 'ok');
});

test('form', () => {
  const bad = orderFromForm({ vms: 'other', program: '', externalId: '', title: '', billRateMax: '-1', submittalLimit: '1.5' });
  assert.deepEqual(Object.keys(bad.errors).sort(), ['billRateMax', 'externalId', 'program', 'submittalLimit', 'title', 'vms']);
  const ok = orderFromForm({
    vms: 'fieldglass',
    program: ' Northwind ',
    externalId: 'FG-1',
    title: 'QA Analyst',
    billRateMax: '82.5',
    submittalLimit: '3',
    positions: '',
    dueAt: '2026-12-05T17:00:00Z',
    jobId: '',
  });
  assert.deepEqual(ok.input, {
    vms: 'FIELDGLASS',
    program: 'Northwind',
    externalId: 'FG-1',
    title: 'QA Analyst',
    billRateMax: 82.5,
    submittalLimit: 3,
    dueAt: '2026-12-05T17:00:00.000Z',
  });
});
