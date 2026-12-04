#!/usr/bin/env node
// Ranking test on past placements (IATS-214). Read only: GETs plus the read-only backtest POST.
//
//   RANKING_TEST_TOKEN=... node scripts/ranking-test/run.mjs \
//     --candidates https://candidate.example --applications https://application.example \
//     --jobs https://job.example [--as-of placed|opened] [--k 10] [--out ./ranking-test]
//
//   node scripts/ranking-test/run.mjs --cases cases.json --candidates http://localhost:8082 \
//     --dev-tenant <uuid>          # local only: dev headers are refused for any other host
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { BATCH, batches, buildCases, casesFromFile, merge, renderMarkdown } from './lib.mjs';

const { values: o } = parseArgs({
  options: {
    candidates: { type: 'string' },
    applications: { type: 'string' },
    jobs: { type: 'string' },
    cases: { type: 'string' },
    'as-of': { type: 'string', default: 'placed' },
    k: { type: 'string', default: '10' },
    out: { type: 'string', default: 'ranking-test' },
    'dev-tenant': { type: 'string' },
    limit: { type: 'string', default: '5000' },
  },
});

function fail(message) {
  console.error(`ranking-test: ${message}`);
  process.exit(1);
}

const isLocal = (u) => ['localhost', '127.0.0.1', '::1', '[::1]'].includes(new URL(u).hostname);

if (!o.candidates) fail('--candidates is required');
const urls = [o.candidates, o.applications, o.jobs].filter(Boolean);
const token = process.env.RANKING_TEST_TOKEN;
let headers;
if (o['dev-tenant']) {
  if (!urls.every(isLocal)) fail('--dev-tenant only works against localhost; use RANKING_TEST_TOKEN');
  headers = { 'X-Jobocate-Tenant-Id': o['dev-tenant'], 'X-Jobocate-Roles': 'RECRUITER' };
} else if (token) {
  headers = { Authorization: `Bearer ${token}` };
} else {
  fail('set RANKING_TEST_TOKEN (or --dev-tenant for a local run)');
}
const k = Number(o.k);
if (!Number.isInteger(k) || k < 1 || k > 100) fail('--k must be 1 to 100');

async function call(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: { ...headers, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) fail(`${method} ${new URL(url).pathname} returned ${res.status}`);
  return res.json();
}

let cases;
let skipped = [];
let source;
if (o.cases) {
  cases = casesFromFile(JSON.parse(await readFile(o.cases, 'utf8')));
  source = 'cases file';
} else {
  if (!o.applications || !o.jobs) fail('--applications and --jobs are required without --cases');
  const placements = await call('GET', `${o.applications}/api/v1/placements?limit=${Number(o.limit)}`);
  const jobsById = new Map();
  for (const jobId of new Set(placements.map((p) => p.jobId).filter(Boolean))) {
    const res = await fetch(`${o.jobs}/api/v1/jobs/${jobId}`, { headers: { ...headers, Accept: 'application/json' } });
    if (res.ok) jobsById.set(jobId, await res.json());
    else if (res.status !== 404) fail(`GET /api/v1/jobs/${jobId} returned ${res.status}`);
  }
  ({ cases, skipped } = buildCases(placements, jobsById, o['as-of']));
  source = `${placements.length} placement(s) from the firm's records`;
}
if (cases.length === 0) fail(`no usable orders (${skipped.length} skipped)`);

const reports = [];
for (const batch of batches(cases, BATCH)) {
  reports.push(await call('POST', `${o.candidates}/api/v1/fit/backtest`, { k, cases: batch }));
}
const merged = merge(reports, k);
const meta = { ranAt: new Date().toISOString(), asOfMode: o.cases ? 'file' : o['as-of'], source };

await mkdir(o.out, { recursive: true });
await writeFile(join(o.out, 'ranking-test.md'), renderMarkdown(merged, skipped, meta));
await writeFile(join(o.out, 'ranking-test.json'), JSON.stringify({ meta, ...merged, skipped }, null, 2));
console.log(`ranking-test: ${merged.summary.cases} order(s) tested, ${skipped.length} skipped. Report in ${o.out}/`);
