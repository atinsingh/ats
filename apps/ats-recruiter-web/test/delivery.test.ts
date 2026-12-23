import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { InboundMail, SubmittalRecord } from '@jobocate/api-sdk';

import {
  DELIVERY_LABEL,
  SENT_QUEUED,
  deliveryNote,
  messageLabel,
  oneClickAllowed,
  proposalNote,
  reviewMode,
  statusLabelFor,
} from '../src/lib/mail/mail.ts';
import { canChase, failedSendsLine, parseWaiting } from '../src/lib/submittals/chase.ts';
import { toSubmittalRows } from '../src/lib/submittals/live.ts';
import { chasesDue, followUpDue, type Submittal } from '../src/lib/submittals/submittals.ts';

const late = new Date('2026-11-30T12:00:00Z');
const rec = (over: Partial<SubmittalRecord>): SubmittalRecord => ({
  id: 's1',
  applicationId: 'a1',
  jobId: 'j1',
  candidateProfileId: 'p1',
  clientId: 'c1',
  channel: 'Direct',
  status: 'CLIENT_REVIEWING',
  submittedAt: '2026-11-20T15:00:00Z',
  createdAt: '2026-11-19T15:00:00Z',
  ...over,
});
const names = { candidates: new Map(), jobs: new Map(), clients: new Map() };

test('a failed or bounced email is never chased and never reads as with the client', () => {
  for (const mailDelivery of ['FAILED', 'BOUNCED'] as const) {
    const [row] = toSubmittalRows([rec({ mailDelivery })], names, 'me');
    assert.equal(row!.sendFailed, true);
    assert.equal(canChase(row!), false);
    assert.equal(followUpDue(row!, late), false);
    assert.deepEqual(chasesDue([row!], late), []);
    assert.equal(statusLabelFor(row!, 'Client reviewing'), 'Send failed');
    assert.equal(deliveryNote(mailDelivery)!.tone, 'danger');
    assert.match(deliveryNote(mailDelivery)!.text, /^Send failed/);
  }
  // The server's own flag is enough.
  const [flagged] = toSubmittalRows([rec({ sendFailed: true })], names, 'me');
  assert.equal(flagged!.sendFailed, true);
  assert.equal(followUpDue(flagged!, late), false);
});

test('a sent or sending email is chased as usual', () => {
  const [sent] = toSubmittalRows([rec({ mailDelivery: 'SENT' })], names, 'me');
  assert.equal(sent!.sendFailed, undefined);
  assert.equal(followUpDue(sent!, late), true);
  assert.equal(statusLabelFor(sent!, 'Client reviewing'), 'Client reviewing');
  assert.equal(deliveryNote('SENT')!.text, 'Email sent');
  assert.equal(deliveryNote('SENDING')!.text, 'Email sending');
  assert.equal(deliveryNote(null), null);
  const plain: Submittal = { ...sent!, mailDelivery: undefined };
  assert.equal(statusLabelFor(plain, 'Client reviewing'), 'Client reviewing');
});

test('thread history labels each outbound email by its delivery', () => {
  assert.equal(messageLabel({ direction: 'INBOUND' }), 'Received');
  assert.equal(messageLabel({ direction: 'OUTBOUND' }), 'Sent');
  assert.equal(messageLabel({ direction: 'OUTBOUND', deliveryStatus: 'SENDING' }), 'Sending');
  assert.equal(messageLabel({ direction: 'OUTBOUND', deliveryStatus: 'FAILED' }), 'Failed');
  assert.equal(messageLabel({ direction: 'OUTBOUND', deliveryStatus: 'BOUNCED' }), 'Bounced');
  assert.equal(DELIVERY_LABEL.SENT, 'Sent');
});

test('after send the email is queued, not sent', () => {
  assert.match(SENT_QUEUED, /^Queued: Insyght is sending it now/);
  assert.doesNotMatch(SENT_QUEUED, /^Sent/);
});

test('Today: emails that could not be delivered', () => {
  assert.equal(failedSendsLine(null), null);
  assert.equal(failedSendsLine({ repliesWaiting: 0, submittalIds: [] }), null);
  assert.equal(failedSendsLine({ repliesWaiting: 0, submittalIds: [], failedSends: 0 }), null);
  assert.equal(
    failedSendsLine({ repliesWaiting: 0, submittalIds: [], failedSends: 1 })!.title,
    '1 email could not be delivered',
  );
  assert.equal(
    failedSendsLine({ repliesWaiting: 0, submittalIds: [], failedSends: 3 })!.title,
    '3 emails could not be delivered',
  );
  assert.equal(parseWaiting({ repliesWaiting: 1, failedSends: 2 })!.failedSends, 2);
  assert.equal(parseWaiting({ repliesWaiting: 1, failedSends: 'x' })!.failedSends, 0);
  assert.equal(parseWaiting({ repliesWaiting: 1 })!.failedSends, 0);
});

const mail = (over: Partial<InboundMail>): InboundMail => ({
  id: 'm1',
  threadId: 't1',
  submittalId: 's1',
  route: 'THREAD',
  fromAddress: 'dana@client.test',
  fromName: 'Dana',
  subject: 'Re: Sam',
  bodyText: 'Yes',
  receivedAt: '2026-12-01T10:00:00Z',
  autoSubmitted: false,
  bounce: false,
  auth: { spf: 'pass', dkim: 'pass', dmarc: 'pass' },
  proposal: null,
  proposalStatus: 'FAILED',
  oneClick: true,
  resolution: null,
  resolvedAt: null,
  ...over,
});

test('a reply Insyght could not read goes to the review form', () => {
  const failed = mail({});
  assert.equal(proposalNote(failed), "Couldn't read this reply. Review it.");
  assert.equal(oneClickAllowed(failed), false);
  assert.equal(reviewMode(failed, false), true);
  assert.equal(proposalNote(mail({ proposalStatus: 'PENDING' })), 'Insyght is reading this reply…');
  assert.equal(
    proposalNote(
      mail({
        proposalStatus: 'READY',
        proposal: { decision: 'PASS', passReason: 'PAY', confidence: 0.9, span: 'too pricey' },
      }),
    ),
    null,
  );
});
