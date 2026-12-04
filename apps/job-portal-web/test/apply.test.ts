import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyFailureMessage,
  isJobId,
  resumeMimeType,
  sourceFromParam,
  validateApplication,
  type ApplyFields,
} from '../src/lib/apply/apply.ts';

const good: ApplyFields = {
  fullName: 'Priya Sharma',
  email: 'priya@example.test',
  phone: '',
  consent: true,
  resume: { name: 'cv.pdf', type: 'application/pdf', size: 1000 },
};

test('a known board is a job board application, other labels stay on the apply link', () => {
  assert.deepEqual(sourceFromParam('Indeed'), { source: 'JOB_BOARD', sourceDetail: 'indeed' });
  assert.deepEqual(sourceFromParam('newsletter-dec'), { source: 'APPLY_LINK', sourceDetail: 'newsletter-dec' });
  assert.deepEqual(sourceFromParam(null), { source: 'APPLY_LINK', sourceDetail: null });
  assert.deepEqual(sourceFromParam(' <script> '), { source: 'APPLY_LINK', sourceDetail: 'script' });
});

test('job ids must be UUIDs before they reach a backend URL', () => {
  assert.equal(isJobId('3f8d4fb6-7bbe-4c26-aac1-ba41b2ff1c63'), true);
  assert.equal(isJobId('../internal/v1/jobs'), false);
});

test('a complete form has no problems', () => {
  assert.deepEqual(validateApplication(good), {});
});

test('the resume and consent are required, and the email must be valid', () => {
  const errors = validateApplication({ ...good, email: 'nope', consent: false, resume: null, fullName: ' ' });
  assert.deepEqual(Object.keys(errors).sort(), ['consent', 'email', 'fullName', 'resume']);
});

test('the resume must be a PDF or Word file of 10 MB or less', () => {
  assert.match(
    validateApplication({ ...good, resume: { name: 'cv.png', type: 'image/png', size: 10 } }).resume ?? '',
    /PDF or Word/,
  );
  assert.match(
    validateApplication({ ...good, resume: { name: 'cv.pdf', type: 'application/pdf', size: 11 * 1024 * 1024 } })
      .resume ?? '',
    /10 MB/,
  );
  // Some browsers send no type for Word files; the extension is enough.
  assert.deepEqual(validateApplication({ ...good, resume: { name: 'CV.docx', type: '', size: 10 } }), {});
});

test('the MIME type falls back to the extension', () => {
  assert.equal(resumeMimeType('cv.DOCX', ''), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  assert.equal(resumeMimeType('cv.pdf', 'application/octet-stream'), 'application/pdf');
  assert.equal(resumeMimeType('cv.txt', 'text/plain'), null);
});

test('backend refusals become plain messages', () => {
  assert.match(applyFailureMessage('application', 409), /already applied/);
  assert.match(applyFailureMessage('intake', 415), /PDF or Word/);
  assert.match(applyFailureMessage('intake', 502), /try again/);
});
