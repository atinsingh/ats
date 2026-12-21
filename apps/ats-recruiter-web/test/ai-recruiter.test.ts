import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  callQuestions,
  clientNote,
  clientQuestion,
  held,
  outreach,
  quotes,
  rewriteProblem,
  spokenAvailability,
  worthACall,
  type Order,
} from '../src/lib/ai-recruiter/draft.ts';
import type { AiArtifact } from '@jobocate/api-sdk';
import type { FitResult } from '../src/lib/vault/vault.ts';

const order: Order = {
  title: 'Java Developer',
  place: 'Toronto, ON',
  skills: ['Java', 'Kafka', 'AWS'],
  minYears: 5,
};
const hit = (skill: string, evidence: string | null) => ({
  skill,
  required: true,
  matched: true,
  evidence,
});
const fit = (over: Partial<FitResult> = {}): FitResult => ({
  candidateProfileId: 'c1',
  fullName: 'Sam Lee',
  score: 80,
  confidence: 'HIGH',
  matched: [
    hit('java', '- Built Java and Kafka services, 2019 - 2024'),
    hit('kafka', '- Built Java and Kafka services, 2019 - 2024'),
  ],
  missingRequired: ['aws'],
  missingNiceToHave: [],
  years: 'MET',
  missingInformation: [],
  trustLevel: 'NONE_FOUND',
  ...over,
});

test('the client note says only what the resume shows, and what it does not', () => {
  assert.equal(
    clientNote(order, fit(), 95),
    'Rate: $95/hr.\nResume shows Java, Kafka and 5+ years of experience.\n“Built Java and Kafka services, 2019 - 2024”\nNot mentioned in the resume: AWS.',
  );
  assert.doesNotMatch(clientNote(order, fit({ years: 'UNKNOWN' })), /years/);
});

test('contact details and skill lists are never quoted', () => {
  for (const line of [
    '- Reach me at 416-555-0107 for Java work',
    '- Java work, sam@x.example',
    '- Java demos at www.sam.example',
    'Java, Kafka',
    'Listed in parsed skills: java',
  ]) {
    assert.deepEqual(quotes(fit({ matched: [hit('java', line)] })), [], line);
  }
});

test('a trust flag holds the note back', () => {
  for (const trustLevel of ['HIGH', 'MEDIUM'] as const) {
    assert.equal(held(fit({ trustLevel })), true);
    assert.equal(clientNote(order, fit({ trustLevel }), 95), 'Rate: $95/hr.');
  }
  assert.equal(held(fit({ trustLevel: 'LOW' })), false);
});

test('the note always fits the box and drops a quote before it cuts one', () => {
  const long = fit({
    matched: [hit('java', `- ${'a'.repeat(190)}`), hit('kafka', `- ${'b'.repeat(190)}`)],
  });
  const many = {
    ...order,
    skills: ['Java', 'Kafka', ...Array.from({ length: 6 }, (_, i) => `Skill number ${i}`)],
  };
  const note = clientNote(
    many,
    { ...long, missingRequired: many.skills.slice(2).map((s) => s.toLowerCase()) },
    95,
  );
  assert.ok(note.length <= 500);
  assert.match(note, /“a{190}”/);
  assert.doesNotMatch(note, /b{3}/);
});

test('pay, dates and permission are asked, not guessed, and the client is not named', () => {
  const qs = callQuestions(order, fit({ years: 'UNKNOWN' }));
  assert.match(qs[0]!, /AWS/);
  assert.match(qs[1]!, /How many years/);
  assert.match(qs.join(' '), /rate.*start.*put you forward/i);
  const mail = outreach(order, fit());
  assert.match(mail.body, /^Hi Sam,/);
  assert.match(mail.body, /rather not hear from me/);
});

test('only people never on the order, with at least half the must-haves', () => {
  const weak = fit({
    candidateProfileId: 'c2',
    matched: [hit('java', null)],
    missingRequired: ['kafka', 'aws'],
  });
  const on = fit({ candidateProfileId: 'c3' });
  assert.deepEqual(
    worthACall(order, [fit(), weak, on], new Set(['c3'])).map((f) => f.candidateProfileId),
    ['c1'],
  );
});

test('a client is asked the question, not shown the advice behind it', () => {
  assert.equal(
    clientQuestion('What is the pay range? Candidates ask first.'),
    'What is the pay range?',
  );
  assert.equal(clientQuestion('Reword before posting: "young team".'), null);
});

test('availability comes only from an approved call note for this job, and only that heading', () => {
  const note = (over: Partial<AiArtifact>) =>
    ({
      id: 'n',
      kind: 'CALL_NOTE',
      status: 'APPROVED',
      relatedJobId: 'j1',
      createdAt: '2026-12-01T00:00:00Z',
      outputText:
        'Call notes (check before saving)\n\nAvailability:\n- Free from January 5.\n- Two weeks notice.\n\nPay and rate:\n- Wants $60.',
      ...over,
    }) as AiArtifact;
  assert.equal(spokenAvailability([note({})], 'j1'), 'Free from January 5. Two weeks notice.');
  const said = (lines: string) => note({ outputText: `Availability:\n${lines}` });
  assert.equal(
    spokenAvailability([said('- Free from January 5\n- On mat leave till March 2')], 'j1'),
    'Free from January 5',
  );
  assert.equal(spokenAvailability([said('- Off until the 9th after surgery')], 'j1'), null);
  assert.equal(
    spokenAvailability([said('- Still available, 2 weeks notice')], 'j1'),
    'Still available, 2 weeks notice',
  );
  assert.equal(spokenAvailability([note({ status: 'READY_FOR_REVIEW' })], 'j1'), null);
  assert.equal(spokenAvailability([note({})], 'j2'), null);
  assert.equal(spokenAvailability([note({ outputText: 'Other:\n- Nice chat.' })], 'j1'), null);
});

test('a rewrite may change words, never a number', () => {
  const before = 'Rate: $95/hr.\nResume shows Java and 5+ years of experience.';
  assert.equal(rewriteProblem(before, 'Java developer with 5+ years. $95/hr.'), null);
  assert.match(rewriteProblem(before, 'Java developer with 8 years. $95/hr, 5.')!, /number/);
  assert.match(rewriteProblem(before, 'Java developer with 5+ years.')!, /number/);
  assert.match(rewriteProblem(before, ' ')!, /nothing/);
  assert.match(rewriteProblem('a', 'a'.repeat(501))!, /too much/);
});
