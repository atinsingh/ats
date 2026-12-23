import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { InboundMail, SubmittalRecord } from '@jobocate/api-sdk';

import {
  acceptPreview,
  authSummary,
  authWarning,
  confirmBody,
  mailRequestOf,
  reviewMode,
  oneClickAllowed,
  sendPayload,
  choiceFrom,
  confidenceLabel,
  confirmProblem,
  copyToProblem,
  domainProblem,
  exportHref,
  localPartProblem,
  mailDraftProblem,
  mailErrorText,
  normaliseDomain,
  notADecision,
  sortInbound,
  DECISION_LABEL,
} from '../src/lib/mail/mail.ts';
import { toSubmittalRows } from '../src/lib/submittals/live.ts';
import { followUpDue, submittalStats, type Submittal } from '../src/lib/submittals/submittals.ts';

const quiet: Submittal = {
  id: 's1',
  candidate: 'Sample Candidate',
  job: 'QA Lead',
  client: 'Contoso',
  channel: 'direct',
  status: 'client-reviewing',
  latest: 'Submitted',
  owner: 'You',
  submittedAt: '2026-11-20T15:00:00Z',
};
const late = new Date('2026-11-30T12:00:00Z');

test('no chase after a recorded decision', () => {
  assert.equal(followUpDue(quiet, late), true);
  // A decision captured since the last outbound, or an unresolved reply or call, holds the chase.
  const held = { ...quiet, replyWaiting: true };
  assert.equal(followUpDue(held, late), false);
  assert.equal(submittalStats([held], late).followUpsDue, 0);
  // Even with a reply-by date that has passed.
  assert.equal(followUpDue({ ...held, replyBy: '2026-11-21T23:59:59Z' }, late), false);
});

test('replyWaiting from the service reaches the row', () => {
  const rec: SubmittalRecord = {
    id: 's1',
    applicationId: 'a1',
    jobId: 'j1',
    candidateProfileId: 'p1',
    clientId: 'c1',
    channel: 'Direct',
    status: 'CLIENT_REVIEWING',
    submittedAt: '2026-11-20T15:00:00Z',
    createdAt: '2026-11-19T15:00:00Z',
    replyWaiting: true,
  };
  const names = { candidates: new Map(), jobs: new Map(), clients: new Map() };
  const [row] = toSubmittalRows([rec], names, 'me');
  assert.equal(row!.replyWaiting, true);
  assert.equal(followUpDue(row!, late), false);
  const [plain] = toSubmittalRows([{ ...rec, replyWaiting: false }], names, 'me');
  assert.equal(plain!.replyWaiting, undefined);
});

test('domains are normalised and obvious mistakes caught before the server', () => {
  assert.equal(normaliseDomain(' https://Acme.CO.uk/jobs '), 'acme.co.uk');
  assert.equal(normaliseDomain('acme.com.'), 'acme.com');
  assert.equal(domainProblem('acme.co.uk'), null);
  assert.match(domainProblem('*.acme.com')!, /wildcard/);
  assert.match(domainProblem('me@acme.com')!, /domain only/);
  assert.match(domainProblem('10.0.0.1')!, /IP/);
  assert.match(domainProblem('localhost')!, /does not look/);
  assert.match(domainProblem('')!, /Enter/);
});

test('sender local part and copy address', () => {
  assert.equal(localPartProblem('jane.doe'), null);
  assert.match(localPartProblem('decisions')!, /kept/);
  assert.match(localPartProblem('s-abc')!, /kept/);
  assert.match(localPartProblem('jane doe')!, /Use up to/);
  assert.equal(copyToProblem('jane@acme.com', 'acme.com'), null);
  assert.equal(copyToProblem('jane@mail.acme.com', 'acme.com'), null);
  assert.match(copyToProblem('jane@gmail.com', 'acme.com')!, /acme\.com/);
  assert.match(copyToProblem('jane@evilacme.com', 'acme.com')!, /acme\.com/);
  assert.match(copyToProblem('a\r\nb@acme.com', 'acme.com')!, /Check/);
});

test('a draft needs a clean address, a one-line subject and a body', () => {
  const ok = {
    toEmail: 'dana@client.test',
    toName: 'Dana',
    subject: 'Sam for QA',
    body: 'Hi',
    attachCv: true,
  };
  assert.equal(mailDraftProblem(ok), null);
  assert.match(mailDraftProblem({ ...ok, toEmail: 'dana@client.test\r\nBcc: x@y.z' })!, /Check/);
  assert.match(mailDraftProblem({ ...ok, subject: 'a\nb' })!, /one line/);
  assert.match(mailDraftProblem({ ...ok, toName: 'Dana\r\nBcc: x' })!, /one line/);
  assert.match(mailDraftProblem({ ...ok, body: ' ' })!, /Write/);
});

test('service codes become plain words', () => {
  const body = (code: string) => JSON.stringify({ error: { code, message: 'x' } });
  assert.match(mailErrorText(409, body('MAIL_DOMAIN_NOT_VERIFIED')), /not verified/);
  assert.match(mailErrorText(409, body('MAIL_DOMAIN_TAKEN')), /Another firm/);
  assert.match(mailErrorText(502, body('MAIL_SEND_FAILED')), /Nothing was sent/);
  assert.match(mailErrorText(403, 'nope'), /administrators/);
});

const mail = (over: Partial<InboundMail>): InboundMail => ({
  id: 'm1',
  threadId: 't1',
  submittalId: 's1',
  route: 'THREAD',
  fromAddress: 'dana@client.test',
  fromName: 'Dana',
  subject: 'Re: Sam',
  bodyText: 'Yes, let us interview Sam.',
  receivedAt: '2026-12-01T10:00:00Z',
  autoSubmitted: false,
  bounce: false,
  auth: { spf: 'pass', dkim: 'pass', dmarc: 'pass' },
  proposal: {
    decision: 'INTERVIEW',
    passReason: null,
    confidence: 0.93,
    span: 'let us interview Sam',
  },
  proposalStatus: 'READY',
  oneClick: true,
  resolution: null,
  resolvedAt: null,
  ...over,
});

test('open replies: one-click first, then newest; resolved ones hidden', () => {
  const rows = sortInbound([
    mail({ id: 'a', oneClick: false, receivedAt: '2026-12-03T10:00:00Z' }),
    mail({ id: 'b', oneClick: true, receivedAt: '2026-12-01T10:00:00Z' }),
    mail({ id: 'c', resolution: 'CONFIRMED' }),
  ]);
  assert.deepEqual(
    rows.map((m) => m.id),
    ['b', 'a'],
  );
});

test('review needs a submittal, a decision and a pass reason', () => {
  const loose = mail({ submittalId: null, threadId: null, route: 'FORWARDING', oneClick: false });
  const c = choiceFrom(loose);
  assert.equal(c.decision, 'INTERVIEW');
  assert.match(confirmProblem(loose, c)!, /which submittal/);
  assert.equal(confirmProblem(loose, { ...c, submittalId: 's9' }), null);
  const pass = mail({
    proposal: { decision: 'PASS', passReason: 'FIT', confidence: 0.5, span: null },
  });
  const p = choiceFrom(pass);
  assert.equal(p.passReason, 'FIT');
  assert.match(confirmProblem(pass, p)!, /did not fit/);
  assert.equal(
    choiceFrom(
      mail({ proposal: { decision: 'OTHER', passReason: null, confidence: 0.9, span: null } }),
    ).decision,
    '',
  );
});

test('signals and labels', () => {
  assert.equal(confidenceLabel(0.9), 'High');
  assert.equal(confidenceLabel(0.7), 'Medium');
  assert.equal(confidenceLabel(0.2), 'Low');
  assert.equal(authSummary(mail({})).warning, null);
  assert.equal(
    authSummary(mail({ auth: { spf: 'pass', dkim: 'fail', dmarc: 'fail' } })).warning,
    'failed',
  );
  assert.match(notADecision(mail({ autoSubmitted: true }))!, /Automatic/);
  assert.match(notADecision(mail({ bounce: true }))!, /Bounce/);
  assert.equal(notADecision(mail({})), null);
  assert.equal(
    exportHref('/api/svc/application/'),
    '/api/svc/application/api/v1/mail/decisions/export.csv',
  );
});

const authed = (spf: string, dkim: string, dmarc: string) =>
  mail({ auth: { spf, dkim, dmarc }, authWarning: undefined });

test('sender checks fail closed: broken results warn and force a review', () => {
  // permerror on DMARC or DKIM is not a pass.
  assert.equal(authWarning(authed('pass', 'pass', 'permerror')), 'failed');
  assert.equal(authWarning(authed('none', 'permerror', 'none')), 'failed');
  assert.equal(authWarning(authed('pass', 'none', 'temperror')), 'unverified');
  // SPF failing on its own still warns while DMARC has not passed.
  assert.equal(authWarning(authed('fail', 'none', 'none')), 'failed');
  assert.equal(authWarning(authed('softfail', 'none', 'none')), 'failed');
  // A DMARC pass settles it.
  assert.equal(authWarning(authed('fail', 'pass', 'pass')), null);
  assert.equal(authWarning(authed('none', 'none', 'pass')), null);
  // Nothing at all could be checked.
  assert.equal(authWarning(authed('none', 'none', 'none')), 'unverified');
  assert.equal(authWarning(mail({ auth: null, authWarning: undefined })), 'unverified');
  assert.match(authSummary(authed('none', 'none', 'none')).text, /could not be verified/);
  // The server's reading wins.
  assert.equal(authWarning(mail({ authWarning: 'unverified' })), 'unverified');
  // A warning never offers one click, even if the row says oneClick.
  assert.equal(oneClickAllowed(mail({})), true);
  assert.equal(oneClickAllowed(authed('fail', 'none', 'none')), false);
  assert.equal(oneClickAllowed(authed('none', 'none', 'none')), false);
  assert.equal(oneClickAllowed(mail({ authWarning: 'failed' })), false);
  assert.deepEqual(
    sortInbound([
      authed('fail', 'none', 'none'),
      { ...mail({ id: 'ok' }), receivedAt: '2026-11-01T00:00:00Z' },
    ]).map((m) => m.id),
    ['ok', 'm1'],
  );
});

const draft = {
  toEmail: ' dana@client.test ',
  toName: 'Dana',
  subject: 'Sam',
  body: 'Hi',
  attachCv: true,
};
const preview = { approvalToken: 'tok-1' };

test('only the previewed email can be sent; an edit after preview needs a new preview', () => {
  const request = mailRequestOf(draft);
  assert.equal(request.toEmail, 'dana@client.test');
  const approved = acceptPreview(1, 1, request, draft, preview);
  assert.ok(approved);
  assert.deepEqual(sendPayload(approved, draft), { request, approvalToken: 'tok-1' });
  // Edited body or unticked CV after the preview: nothing can be sent.
  assert.equal(sendPayload(approved, { ...draft, body: 'Hi there' }), null);
  assert.equal(sendPayload(approved, { ...draft, attachCv: false }), null);
  assert.equal(sendPayload(null, draft), null);
});

test('a late preview answer to an older request is ignored', () => {
  const request = mailRequestOf(draft);
  // A newer request was made (or the preview was cleared) while this one was out.
  assert.equal(acceptPreview(2, 1, request, draft, preview), null);
  // The draft changed while it was out.
  assert.equal(acceptPreview(1, 1, request, { ...draft, subject: 'Other' }, preview), null);
  // No token, nothing to approve.
  assert.equal(acceptPreview(1, 1, request, draft, { approvalToken: '' }), null);
});

test('a changed email after the preview reads plainly', () => {
  const body = JSON.stringify({ error: { code: 'MAIL_PREVIEW_MISMATCH', message: 'x' } });
  assert.equal(mailErrorText(409, body), 'The email changed after the preview. Preview it again.');
});

const withAuth = (spf: string, dkim: string, dmarc: string, aligned?: boolean) =>
  mail({ auth: { spf, dkim, dmarc, aligned }, authWarning: undefined });

test('no warning only for a DMARC pass or an aligned SPF or DKIM pass', () => {
  assert.equal(authWarning(withAuth('pass', 'pass', 'none', false)), 'unverified');
  assert.equal(authWarning(withAuth('pass', 'pass', 'none', true)), null);
  assert.equal(authWarning(withAuth('pass', 'pass', 'none')), 'unverified');
  assert.equal(authWarning(withAuth('neutral', 'none', 'none')), 'unverified');
  assert.equal(authWarning(withAuth('temperror', 'none', 'none')), 'unverified');
  assert.equal(authWarning(withAuth('pass', 'none', 'none', false)), 'unverified');
  // Aligned counts only alongside a pass.
  assert.equal(authWarning(withAuth('neutral', 'none', 'none', true)), 'unverified');
  assert.equal(authWarning(withAuth('none', 'none', 'pass', false)), null);
  assert.equal(authWarning(withAuth('fail', 'none', 'none', true)), 'failed');
});

test('a reply with a warning: no prefilled decision, review form, explicit acknowledgement', () => {
  const warned = mail({ authWarning: 'unverified', oneClick: true });
  const c = choiceFrom(warned);
  assert.equal(c.decision, '');
  assert.equal(c.passReason, '');
  assert.equal(c.acknowledged, false);
  // The form shows whether or not the person opened it.
  assert.equal(reviewMode(warned, false), true);
  // One click is never allowed for it.
  assert.equal(
    confirmBody(warned, { ...c, decision: 'INTERVIEW', acknowledged: true }, false),
    null,
  );
  // A choice is required, then the box.
  assert.match(confirmProblem(warned, c)!, /decided/);
  assert.match(confirmProblem(warned, { ...c, decision: 'INTERVIEW' })!, /Tick the box/);
  assert.deepEqual(confirmBody(warned, { ...c, decision: 'INTERVIEW', acknowledged: true }, true), {
    submittalId: undefined,
    decision: 'INTERVIEW',
    passReason: undefined,
    note: undefined,
    reviewed: true,
    warningAcknowledged: true,
  });
});

test('one click sends reviewed=false; the review form sends reviewed=true', () => {
  const clean = mail({});
  assert.equal(reviewMode(clean, false), false);
  assert.equal(reviewMode(clean, true), true);
  const one = confirmBody(clean, choiceFrom(clean), false);
  assert.equal(one!.reviewed, false);
  assert.equal(one!.warningAcknowledged, false);
  assert.equal(one!.decision, 'INTERVIEW');
  assert.equal(confirmBody(clean, choiceFrom(clean), true)!.reviewed, true);
  // Not one-click on the server: one click is refused, the form must be used.
  const notOne = mail({ oneClick: false });
  assert.equal(reviewMode(notOne, false), true);
  assert.equal(confirmBody(notOne, choiceFrom(notOne), false), null);
  // Never a defaulted decision.
  assert.equal(confirmBody(clean, { ...choiceFrom(clean), decision: '' }, true), null);
});

test('a DMARC fail is failed even when SPF or DKIM claims an aligned pass', () => {
  const m = mail({
    auth: { spf: 'pass', dkim: 'pass', dmarc: 'fail', aligned: true },
    authWarning: undefined,
  });
  assert.equal(authWarning(m), 'failed');
  const p = mail({
    auth: { spf: 'pass', dkim: 'none', dmarc: 'permerror', aligned: true },
    authWarning: undefined,
  });
  assert.equal(authWarning(p), 'failed');
});

test('a reply from a different address than the one sent to: never one click, ticked review', () => {
  const other = mail({ authWarning: 'different_sender', oneClick: true });
  assert.equal(authWarning(other), 'different_sender');
  assert.equal(oneClickAllowed(other), false);
  assert.equal(reviewMode(other, false), true);
  assert.match(authSummary(other).text, /different address than the one you sent to/);
  const c = choiceFrom(other);
  assert.equal(c.decision, '');
  assert.equal(
    confirmBody(other, { ...c, decision: 'PASS', passReason: 'PAY', acknowledged: true }, false),
    null,
  );
  assert.match(confirmProblem(other, { ...c, decision: 'QUESTION' })!, /Tick the box/);
  const body = confirmBody(other, { ...c, decision: 'QUESTION', acknowledged: true }, true)!;
  assert.equal(body.reviewed, true);
  assert.equal(body.warningAcknowledged, true);
});

test('an offer recorded on the submittal has its own wording in the decisions list', () => {
  assert.equal(DECISION_LABEL.OFFER, 'Made an offer');
});
