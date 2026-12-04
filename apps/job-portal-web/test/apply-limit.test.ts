import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clientAddress, createLimiter, looksScripted } from '../src/lib/apply/limit.ts';

test('a key gets its attempts, then waits for the next window', () => {
  const limit = createLimiter(3, 60_000);
  assert.equal(limit.take('a', 0), true);
  assert.equal(limit.take('a', 1), true);
  assert.equal(limit.take('a', 2), true);
  assert.equal(limit.take('a', 3), false);
  assert.equal(limit.take('b', 3), true, 'another visitor is not slowed by the first');
  assert.equal(limit.take('a', 60_000), true, 'a new window starts fresh');
});

test('memory stays bounded when many addresses arrive', () => {
  const limit = createLimiter(1, 60_000, 2);
  assert.equal(limit.take('a', 0), true);
  assert.equal(limit.take('b', 0), true);
  assert.equal(limit.take('c', 0), true);
  assert.equal(limit.take('a', 1), true, 'the oldest key was forgotten to make room');
});

test('the first forwarded hop is the visitor', () => {
  assert.equal(clientAddress('203.0.113.5, 10.0.0.2', null), '203.0.113.5');
  assert.equal(clientAddress(null, '198.51.100.7'), '198.51.100.7');
  assert.equal(clientAddress(null, null), 'unknown');
});

test('a filled hidden field marks a script', () => {
  assert.equal(looksScripted(''), false);
  assert.equal(looksScripted('http://spam.example'), true);
});
