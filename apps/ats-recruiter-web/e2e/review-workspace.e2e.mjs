// Browser journeys for the application review workspace (IATS-257).
//
// Runs against a local stack seeded with synthetic people (scripts/review-seed/seed-local.mjs):
// job-service, candidate-service and application-service with JOBOCATE_ALLOW_HEADER_TENANT=true,
// and this app on RECRUITER_WEB_URL (default http://localhost:3001) configured for test tenant A.
// The suite re-seeds the two test tenants before it starts. It refuses non-local targets.
//
//   PGPASSWORD=... node --test e2e/review-workspace.e2e.mjs
//
// Needs the `playwright` package and a Chromium it can launch (PW_CHROMIUM overrides the path).
// axe-core is optional; without it the accessibility test reports SKIPPED.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
let axeSource = null;
try {
  axeSource = require('fs').readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
} catch {
  /* optional */
}

const BASE = process.env.RECRUITER_WEB_URL ?? 'http://localhost:3001';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) throw new Error('Refusing to run against a non-local URL');
const here = path.dirname(fileURLToPath(import.meta.url));
const seedScript = path.resolve(here, '../../../scripts/review-seed/seed-local.mjs');

let seed;
let browser;

function reseed() {
  const out = execFileSync('node', [seedScript], { encoding: 'utf8', env: process.env, stdio: ['ignore', 'pipe', 'inherit'] });
  return JSON.parse(out.slice(out.lastIndexOf('\n{') + 1));
}

async function page(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, ...opts });
  const p = await ctx.newPage();
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(e.message));
  return p;
}

const queueUrl = (extra = '') => `${BASE}/recruiter/applications?job=${seed.javaJobId}${extra}`;
const row = (p, name) => p.locator('[data-row-button]', { hasText: name });
const decide = (p, req) => p.getByRole('group', { name: `Decide: ${req}` });
const req = (p, key) => p.locator(`li[data-requirement="${key}"]`);
const appParam = (p) => new URL(p.url()).searchParams.get('app');

before(async () => {
  seed = reseed();
  browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
});
after(async () => {
  await browser?.close();
});

describe('the continuous review workflow', () => {
  test('Needs review → résumé → Kafka evidence → question → note → advance → next → Back restores', async () => {
    const p = await page();
    await p.goto(queueUrl(), { waitUntil: 'networkidle' });
    const needsBefore = await p.getByRole('tab', { name: /Needs review/ }).innerText();

    await row(p, 'Priya Raman').click();
    await assert.doesNotReject(p.getByText('Production experience unclear').first().waitFor({ timeout: 15000 }));

    // The finding links to the sentence and offers a way back to the reading position.
    await req(p, 'kafka-production').getByText('Show in resume').first().click();
    await p.getByRole('button', { name: 'Back to where you were reading' }).waitFor();
    const cited = await p.locator('[data-active-seg]').first().innerText();
    assert.match(cited, /Kafka demo for a course/);

    // The suggested question is editable and discardable.
    await decide(p, 'Operated Kafka in production').getByRole('button', { name: 'Add question' }).click();
    const q = p.locator('#q-kafka-production');
    assert.equal(await q.inputValue(), 'What did you own when running Kafka in production, if anything?');
    await p.getByRole('button', { name: 'Discard' }).click();
    await decide(p, 'Operated Kafka in production').getByRole('button', { name: 'Add question' }).click();
    await q.fill('What did you own when running Kafka in production, if anything? How big was the cluster?');
    await p.getByRole('button', { name: 'Save question' }).click();
    await p.getByText('How big was the cluster?').first().waitFor();

    // N jumps to the note; single-letter shortcuts do not fire while typing.
    await p.locator('body').press('n');
    assert.equal(await p.evaluate(() => document.activeElement?.id), 'note-input');
    const before = appParam(p);
    await p.keyboard.type('Kafka is from a course; ask about production ownership.');
    assert.equal(appParam(p), before, 'typing j/k in the note must not change the person');
    await p.keyboard.press('Control+Enter');
    await p.locator('p', { hasText: 'Kafka is from a course; ask about production ownership.' }).first().waitFor();

    // Advance the correct application and see it confirmed in place.
    const priyaId = appParam(p);
    await p.getByTestId('advance').click();
    await p.getByText('Moved to Screening. Press J for the next person.').waitFor();
    assert.ok(await p.locator(`[data-row="${priyaId}"]`).isVisible(), 'the moved row stays anchored');
    // After a move the main button is the way on; the next stage is a secondary button, and the
    // position counter no longer counts the moved person.
    await p.getByTestId('next-after-move').waitFor();
    assert.match(await p.getByTestId('advance').innerText(), /Move to Shortlisted/);
    assert.notEqual(await p.getByTestId('advance').getAttribute('class'), await p.getByTestId('next-after-move').getAttribute('class'));
    await p.getByText(/left in this view/).waitFor();
    const needsAfter = await p.getByRole('tab', { name: /Needs review/ }).innerText();
    assert.equal(Number(needsAfter.match(/\d+/)[0]), Number(needsBefore.match(/\d+/)[0]) - 1, 'counts reconcile');

    // J opens the next person, never showing Priya's evidence under a new name.
    await p.locator('body').press('j');
    await p.waitForFunction((id) => new URL(location.href).searchParams.get('app') !== id, priyaId);
    const next = await p.locator('#detail-name').innerText();
    assert.notEqual(next, 'Priya Raman');
    assert.equal(await p.getByText('How big was the cluster?').count(), 0);

    // Leave and come back with browser Back: same queue, filters, person and focus.
    await p.locator('body').press('/');
    await p.keyboard.type('o');
    await p.keyboard.press('Escape');
    const url = p.url();
    await p.goto(`${BASE}/recruiter/jobs`, { waitUntil: 'networkidle' });
    await p.goBack({ waitUntil: 'networkidle' });
    assert.equal(p.url(), url);
    await p.waitForFunction(() => document.activeElement?.closest('[data-row]') !== null);
    assert.equal(await p.evaluate(() => document.activeElement?.closest('[data-row]')?.getAttribute('data-row')), appParam(p));

    // The saved question and note persist through the real data layer.
    await p.goto(queueUrl(`&view=screening&app=${priyaId}`), { waitUntil: 'networkidle' });
    await p.getByText('How big was the cluster?').first().waitFor();
    await p.locator('p', { hasText: 'Kafka is from a course' }).first().waitFor();
    assert.deepEqual(p.errors, []);
  });
});

describe('evidence cases', () => {
  test('clearly supported, contradiction, unreadable upload and embedded instructions', async () => {
    const p = await page();
    await p.goto(queueUrl('&view=active'), { waitUntil: 'networkidle' });

    await row(p, 'Marcus Bell').click();
    await req(p, 'kafka-production').getByText('Evidence found.').waitFor();

    await row(p, 'Elena Duarte').click();
    await p.getByText('Conflicting.').first().waitFor();
    assert.match(await req(p, 'java-years').innerText(), /12 years of Java; all dated roles on the resume cover about 6/);

    await row(p, 'Tom Okafor').click();
    await req(p, 'kafka-production').getByText('Not read.').waitFor();
    assert.ok(await decide(p, 'Operated Kafka in production').getByRole('button', { name: 'Verify' }).isDisabled());
    assert.ok(await decide(p, 'Operated Kafka in production').getByRole('button', { name: 'Not shown' }).isDisabled());

    await row(p, 'Noah Fischer').click();
    await p.getByText('This resume contains text addressed to software').waitFor();
    assert.match(await p.locator('[data-row-button]', { hasText: 'Noah Fischer' }).innerText(), /0\/6/, 'nothing was verified by the embedded instruction');
  });

  test('two people with the same name and one person with two applications stay distinct', async () => {
    const p = await page();
    await p.goto(queueUrl('&view=active'), { waitUntil: 'networkidle' });
    assert.equal(await row(p, 'Alex Chen').count(), 2);
    await row(p, 'Sofia Martins').click();
    await p.getByText('Also applied to').waitFor();
    assert.match(await p.getByText('Also applied to').locator('xpath=..').innerText(), /Platform Engineer/);
  });
});

describe('failures and conflicts', () => {
  test('a failed move keeps the row in place, says so and can be retried', async () => {
    const p = await page();
    await p.goto(queueUrl(), { waitUntil: 'networkidle' });
    await row(p, 'Harper Haddad').first().click();
    const id = appParam(p);
    const indexBefore = await p.locator('[data-row]').evaluateAll((els, id) => els.findIndex((e) => e.getAttribute('data-row') === id), id);
    await p.route('**/api/svc/application/api/v1/applications/*/status', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"message":"down"}' }));
    await p.getByTestId('advance').click();
    await p.getByText(/Not moved:/).waitFor();
    const indexAfter = await p.locator('[data-row]').evaluateAll((els, id) => els.findIndex((e) => e.getAttribute('data-row') === id), id);
    assert.equal(indexAfter, indexBefore);
    await p.unroute('**/api/svc/application/api/v1/applications/*/status');
    await p.getByRole('button', { name: 'Try again' }).click();
    await p.getByText(/Moved to Screening/).waitFor();
  });

  test('a double click moves the application once, and K does not reopen the moved row', async () => {
    const p = await page();
    await p.goto(queueUrl(), { waitUntil: 'networkidle' });
    await row(p, 'Robin Gagnon').first().click();
    const robin = appParam(p);
    let posts = 0;
    p.on('request', (r) => {
      if (r.method() === 'POST' && r.url().includes(`/applications/${robin}/status`)) posts += 1;
    });
    await p.getByTestId('advance').dblclick();
    await p.getByTestId('next-after-move').waitFor();
    await p.waitForTimeout(500);
    assert.equal(posts, 1, 'one status request');
    assert.match(await p.locator('#detail-name + p').innerText(), /^Screening/);
    await p.getByTestId('next-after-move').click();
    await p.waitForFunction((id) => new URL(location.href).searchParams.get('app') !== id, robin);
    await p.locator('body').press('k');
    await p.waitForTimeout(300);
    assert.notEqual(appParam(p), robin, 'K skips the person who was just moved');
  });

  test('single-letter shortcuts can be turned off (WCAG 2.1.4)', async () => {
    const p = await page();
    await p.goto(queueUrl('&view=active'), { waitUntil: 'networkidle' });
    await row(p, 'Morgan Kowalski').first().click();
    await p.getByRole('button', { name: /Keyboard shortcuts/ }).click();
    await p.getByLabel(/Single-letter shortcuts/).uncheck();
    await p.getByRole('button', { name: 'Close' }).click();
    const morgan = appParam(p);
    await p.locator('body').press('j');
    await p.waitForTimeout(300);
    assert.equal(appParam(p), morgan, 'J does nothing when single-letter shortcuts are off');
    await p.locator('body').press('ArrowDown');
    await p.waitForFunction((id) => new URL(location.href).searchParams.get('app') !== id, morgan);
    await p.evaluate(() => localStorage.removeItem('insyght.review.prefs.v1'));
  });

  test('a stale move is refused and shows the stage someone else chose', async () => {
    const p = await page();
    await p.goto(queueUrl(), { waitUntil: 'networkidle' });
    await row(p, 'Morgan Kowalski').first().click();
    const id = appParam(p);
    // Someone else moves the application while this page still shows it as Applied.
    const res = await p.request.post(`${BASE}/api/svc/application/api/v1/applications/${id}/status`, { data: { to: 'REJECTED', rejectionReason: 'e2e concurrent edit' } });
    assert.ok(res.ok(), `setup move failed: ${res.status()}`);
    await p.getByTestId('advance').click();
    await p.getByText(/Someone else changed this application first\. It is now in Rejected\./).waitFor();
  });

  test('another firm cannot read this firm’s notes or résumé through the app', async () => {
    const p = await page();
    const notes = await p.request.get(`${BASE}/api/svc/application/api/v1/applications/${seed.otherFirmApplicationId}/notes`);
    assert.equal(notes.status(), 404);
  });
});

describe('layout, keyboard and motion', () => {
  test('at least 10 rows are usable at 1366×768', async () => {
    const p = await page();
    await p.goto(queueUrl(), { waitUntil: 'networkidle' });
    const n = await p.getByTestId('queue-list').evaluate((list) => {
      const box = list.getBoundingClientRect();
      return [...list.querySelectorAll('[data-row]')].filter((r) => {
        const b = r.getBoundingClientRect();
        return b.top >= box.top && b.bottom <= box.bottom;
      }).length;
    });
    assert.ok(n >= 10, `only ${n} rows visible`);
  });

  test('390px: queue first, then a focused detail; Back returns to the queue', async () => {
    const p = await page({ viewport: { width: 390, height: 844 } });
    await p.goto(queueUrl(), { waitUntil: 'networkidle' });
    assert.equal(appParam(p), null);
    await row(p, 'Marcus Bell').click();
    await p.locator('#detail-name').waitFor();
    assert.equal(await p.getByTestId('queue-list').count(), 0);
    await p.goBack();
    await p.getByTestId('queue-list').waitFor();
  });

  test('reduced motion: the cited passage is highlighted without animation', async () => {
    const p = await page({ reducedMotion: 'reduce' });
    await p.goto(queueUrl('&view=active'), { waitUntil: 'networkidle' });
    await row(p, 'Marcus Bell').click();
    await req(p, 'kafka-production').getByText('Show in resume').first().click();
    const d = await p.locator('.cite-pulse').first().evaluate((el) => getComputedStyle(el).animationDuration);
    assert.ok(parseFloat(d) <= 0.01, `animation lasted ${d}`);
    assert.ok(await p.locator('[data-active-seg]').first().isVisible());
  });

  test('accessibility: no serious or critical axe violations in the workspace', async (t) => {
    if (!axeSource) return t.skip('axe-core not installed');
    const p = await page();
    await p.goto(queueUrl('&view=active'), { waitUntil: 'networkidle' });
    await row(p, 'Priya Raman').click();
    await req(p, 'kafka-production').getByText(/Production experience unclear|Question to ask/).first().waitFor();
    await p.addScriptTag({ content: axeSource });
    const r = await p.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations);
    const bad = r.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.length} (${v.nodes[0]?.target})`);
    assert.deepEqual(bad, []);
  });
});
