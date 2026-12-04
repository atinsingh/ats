import assert from 'node:assert/strict';
import { test } from 'node:test';

import { crossSiteWrite } from '../src/lib/proxy/origin.ts';

const host = 'app.test.insyght.ai';

test('reads are never refused', () => {
  assert.equal(crossSiteWrite({ method: 'GET', origin: 'https://evil.example', secFetchSite: 'cross-site', host }), false);
});

test('writes from this app pass', () => {
  assert.equal(crossSiteWrite({ method: 'POST', origin: `https://${host}`, secFetchSite: 'same-origin', host }), false);
  // Server-to-server calls send neither header.
  assert.equal(crossSiteWrite({ method: 'POST', origin: null, secFetchSite: null, host }), false);
});

test('writes from the portal or another site are refused', () => {
  assert.equal(crossSiteWrite({ method: 'POST', origin: 'https://apply.test.insyght.ai', secFetchSite: 'same-site', host }), true);
  assert.equal(crossSiteWrite({ method: 'DELETE', origin: 'https://apply.test.insyght.ai', secFetchSite: null, host }), true);
  assert.equal(crossSiteWrite({ method: 'POST', origin: 'null', secFetchSite: null, host }), true);
  assert.equal(crossSiteWrite({ method: 'PUT', origin: null, secFetchSite: 'cross-site', host }), true);
});
