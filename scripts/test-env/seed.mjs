#!/usr/bin/env node
/**
 * Seeds the internal test environment: tester sign-ins in Keycloak, and a demo staffing firm with
 * clients, jobs, sample candidates (generated PDF resumes), applications at different stages, a
 * submittal and an interview. Every person here is made up; never put real candidate data in.
 *
 * Run by scripts/test-env/up.sh with infra/test-env/.env loaded. Safe to run again: accounts are
 * updated in place and demo data is only added once per firm.
 */
import { createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const env = process.env;
const KC = env.SEED_KEYCLOAK_URL ?? 'http://127.0.0.1:8180';
const REALM = 'insyght';
const CLIENT_ID = 'insyght-recruiter-web';
const TENANT = env.SEED_TENANT_ID ?? '11111111-1111-1111-1111-111111111111';
const FIRM_NAME = 'Maple Ridge Staffing (demo)';
const SVC = {
  job: env.SEED_JOB_URL ?? 'http://127.0.0.1:8082',
  candidate: env.SEED_CANDIDATE_URL ?? 'http://127.0.0.1:8083',
  application: env.SEED_APPLICATION_URL ?? 'http://127.0.0.1:8084',
};
const need = (k) => env[k] || fail(`${k} is not set (load infra/test-env/.env first)`);

function fail(msg) {
  console.error(`seed: ${msg}`);
  process.exit(1);
}
const log = (msg) => console.log(`  ${msg}`);

// ---------------------------------------------------------------- Keycloak

const TESTERS = [
  { username: 'avery.admin', first: 'Avery', last: 'Admin', roles: ['TENANT_ADMIN', 'RECRUITER', 'COMPLIANCE_ADMIN', 'FINANCE_ADMIN'], note: 'firm admin: privacy, retention, audit, check settings' },
  { username: 'riley.recruiter', first: 'Riley', last: 'Recruiter', roles: ['RECRUITER', 'INTERVIEWER'], note: 'recruiter' },
  { username: 'sam.recruiter', first: 'Sam', last: 'Recruiter', roles: ['RECRUITER', 'INTERVIEWER', 'HIRING_MANAGER'], note: 'recruiter and interviewer' },
  { username: 'insyght.staff', first: 'Insyght', last: 'Staff', roles: ['SUPER_ADMIN', 'TENANT_ADMIN', 'RECRUITER'], note: 'Insyght staff: background check partner settings' },
];

async function kcAdminToken() {
  const res = await fetch(`${KC}/realms/master/protocol/openid-connect/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'password',
      client_id: 'admin-cli',
      username: need('KEYCLOAK_ADMIN'),
      password: need('KEYCLOAK_ADMIN_PASSWORD'),
    }),
  });
  if (!res.ok) fail(`Keycloak admin sign-in failed (${res.status})`);
  return (await res.json()).access_token;
}

async function kc(token, method, path, body) {
  const res = await fetch(`${KC}/admin/realms/${REALM}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok && res.status !== 409) fail(`Keycloak ${method} ${path} -> ${res.status} ${await res.text()}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

async function seedKeycloak() {
  const token = await kcAdminToken();
  const appUrl = (env.PUBLIC_RECRUITER_URL ?? 'http://localhost:3001').replace(/\/$/, '');

  // Let the recruiter app's address redirect back after sign-in and sign-out.
  const [client] = await kc(token, 'GET', `/clients?clientId=${CLIENT_ID}`);
  if (!client) fail(`client ${CLIENT_ID} missing from realm ${REALM}`);
  const uniq = (xs) => [...new Set(xs)];
  client.redirectUris = uniq([...(client.redirectUris ?? []), `${appUrl}/*`]);
  client.webOrigins = uniq([...(client.webOrigins ?? []), appUrl]);
  const logout = (client.attributes?.['post.logout.redirect.uris'] ?? '').split('##').filter(Boolean);
  client.attributes = { ...client.attributes, 'post.logout.redirect.uris': uniq([...logout, `${appUrl}/*`]).join('##') };
  await kc(token, 'PUT', `/clients/${client.id}`, client);

  const password = need('TESTER_PASSWORD');
  const people = [];
  for (const t of TESTERS) {
    const email = `${t.username}@demo-staffing.example`;
    let [user] = await kc(token, 'GET', `/users?exact=true&username=${encodeURIComponent(t.username)}`);
    const rep = {
      username: t.username,
      email,
      firstName: t.first,
      lastName: t.last,
      enabled: true,
      emailVerified: true,
      attributes: { tenant_id: [TENANT] },
    };
    if (!user) {
      await kc(token, 'POST', '/users', rep);
      [user] = await kc(token, 'GET', `/users?exact=true&username=${encodeURIComponent(t.username)}`);
    } else {
      await kc(token, 'PUT', `/users/${user.id}`, { ...user, ...rep });
    }
    await kc(token, 'PUT', `/users/${user.id}/reset-password`, { type: 'password', value: password, temporary: false });
    const roles = await Promise.all(t.roles.map((r) => kc(token, 'GET', `/roles/${r}`)));
    await kc(token, 'POST', `/users/${user.id}/role-mappings/realm`, roles);
    people.push({ ...t, id: user.id, email, name: `${t.first} ${t.last}` });
  }
  return people;
}

// ------------------------------------------------------------- database

function psql(sql) {
  const args = ['compose', '--env-file', 'infra/test-env/.env', '-f', 'infra/docker/docker-compose.yml', '-f', 'infra/docker/docker-compose.test-env.yml',
    'exec', '-T', 'postgres', 'psql', '-v', 'ON_ERROR_STOP=1', '-q', '-U', env.POSTGRES_USER ?? 'jobocate', '-d', env.POSTGRES_DB ?? 'jobocate'];
  return execFileSync('docker', args, { input: sql, encoding: 'utf8' });
}

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

function seedDirectory(people) {
  // Colleague names in the Activity log and on submittals come from tenant-auth-service's users.
  const rows = people
    .map((p) => `(${q(p.id)}, ${q(p.email)}, ${q(p.name)}, now())`)
    .join(',\n');
  psql(`
    UPDATE tenants SET display_name = ${q(FIRM_NAME)} WHERE id = ${q(TENANT)};
    INSERT INTO users (id, email, display_name, email_verified_at) VALUES
    ${rows}
    ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, display_name = EXCLUDED.display_name;
  `);
  // The colleagues list reads role grants, so each tester gets theirs in this firm.
  const grants = people
    .flatMap((p) => p.roles.map((r) => `(${q(p.id)}, ${q(TENANT)}, ${q(r)})`))
    .join(',\n');
  psql(`
    INSERT INTO user_roles (id, user_id, tenant_id, role)
    SELECT gen_random_uuid(), g.user_id::uuid, g.tenant_id::uuid, g.role
    FROM (VALUES ${grants}) AS g(user_id, tenant_id, role)
    WHERE NOT EXISTS (
      SELECT 1 FROM user_roles r
      WHERE r.user_id = g.user_id::uuid AND r.tenant_id = g.tenant_id::uuid AND r.role = g.role AND r.revoked_at IS NULL);
  `);
}

// ------------------------------------------------------------ API calls

function serviceToken(person) {
  // Short-lived HS256 token for this script only, signed with the services' own secret.
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: person.id, tenant_id: TENANT, roles: person.roles, iat: now, exp: now + 900 })}`;
  return `${body}.${createHmac('sha256', need('JOBOCATE_JWT_SECRET')).update(body).digest('base64url')}`;
}

function api(person) {
  const auth = { Authorization: `Bearer ${serviceToken(person)}` };
  return async (service, method, path, body, { form, ok404 } = {}) => {
    const res = await fetch(`${SVC[service]}${path}`, {
      method,
      headers: form ? auth : { ...auth, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: form ?? (body ? JSON.stringify(body) : undefined),
    });
    const text = await res.text();
    if (!res.ok) {
      if (ok404 && res.status === 404) return null;
      throw new Error(`${method} ${service}${path} -> ${res.status} ${text.slice(0, 300)}`);
    }
    return text ? JSON.parse(text) : null;
  };
}

// --------------------------------------------------------- demo content

const CLIENTS = [
  { name: 'Northwind Logistics (demo)', channel: 'DIRECT' },
  { name: 'Lakeshore Health Group (demo)', channel: 'DIRECT' },
];

const JOBS = [
  {
    title: 'Senior Java Developer',
    client: 0,
    location: 'Toronto, ON',
    locationCity: 'Toronto', locationRegion: 'ON', locationCountry: 'CA',
    employmentType: 'CONTRACT', remotePolicy: 'HYBRID',
    experienceMinYears: 5,
    skills: ['Java', 'Spring Boot', 'Kafka', 'PostgreSQL', 'AWS'],
    description: 'Contract role building event-driven shipment tracking services for a logistics client.',
  },
  {
    title: 'Payroll Administrator',
    client: 0,
    location: 'Mississauga, ON',
    locationCity: 'Mississauga', locationRegion: 'ON', locationCountry: 'CA',
    employmentType: 'FULL_TIME', remotePolicy: 'ONSITE',
    experienceMinYears: 2,
    skills: ['Payroll', 'ADP', 'Excel', 'Year-end', 'CPP and EI'],
    description: 'Run bi-weekly Canadian payroll for 600 employees, including year-end and remittances.',
  },
  {
    title: 'Registered Practical Nurse',
    client: 1,
    location: 'Hamilton, ON',
    locationCity: 'Hamilton', locationRegion: 'ON', locationCountry: 'CA',
    employmentType: 'FULL_TIME', remotePolicy: 'ONSITE',
    experienceMinYears: 1,
    skills: ['RPN', 'Long-term care', 'Medication administration', 'CPR'],
    description: 'Long-term care home, day and evening rotation. Current CNO registration required.',
  },
];

// Made-up people. Two share a phone number and most of a resume, and one stuffs the job's
// keywords into a list, so the Trust Score and Database Health Report have something to find.
const PEOPLE = [
  { name: 'Jordan Patel', job: 0, years: 8, city: 'Toronto', skills: ['Java', 'Spring Boot', 'Kafka', 'PostgreSQL', 'AWS', 'Docker'], employers: ['Harbourfront Systems', 'Queen Street Analytics'], stage: 'SHORTLISTED' },
  { name: 'Morgan Chen', job: 0, years: 6, city: 'Markham', skills: ['Java', 'Spring Boot', 'PostgreSQL', 'Microservices'], employers: ['Don Valley Software'], stage: 'INTERVIEW_SCHEDULED' },
  { name: 'Taylor Nguyen', job: 0, years: 3, city: 'Toronto', skills: ['Python', 'Django', 'AWS'], employers: ['Junction Labs'], stage: 'APPLIED' },
  { name: 'Casey Okafor', job: 0, years: 10, city: 'Oakville', skills: ['Java', 'Kafka', 'AWS', 'Kubernetes'], employers: ['Bronte Freight Tech', 'Lakeshore Data'], stage: 'OFFERED' },
  { name: 'Alex Moreau', job: 1, years: 4, city: 'Mississauga', skills: ['Payroll', 'ADP', 'Excel', 'Year-end', 'CPP and EI'], employers: ['Credit River Manufacturing'], stage: 'SCREENING' },
  { name: 'Jamie Singh', job: 1, years: 1, city: 'Brampton', skills: ['Bookkeeping', 'QuickBooks', 'Excel'], employers: ['Peel Accounting Services'], stage: 'APPLIED' },
  { name: 'Robin Tremblay', job: 2, years: 5, city: 'Hamilton', skills: ['RPN', 'Long-term care', 'Medication administration', 'CPR', 'Wound care'], employers: ['Escarpment Care Home'], stage: 'SHORTLISTED' },
  { name: 'Drew Campbell', job: 2, years: 2, city: 'Burlington', skills: ['RPN', 'CPR', 'Dementia care'], employers: ['Bay Area Seniors Residence'], stage: 'APPLIED' },
  // Vault-only people (no application) so ranking the database has more to look through.
  { name: 'Quinn Lefebvre', years: 7, city: 'Toronto', skills: ['Java', 'Spring Boot', 'Kafka', 'PostgreSQL'], employers: ['Distillery Digital'] },
  { name: 'Avery Kowalski', years: 9, city: 'Etobicoke', skills: ['Payroll', 'Ceridian', 'ADP', 'Year-end', 'CPP and EI', 'Excel'], employers: ['Humber Bay Foods'] },
  { name: 'Parker Haddad', years: 4, city: 'Toronto', skills: ['Java', 'Spring Boot', 'Kafka', 'PostgreSQL', 'AWS', 'Java', 'Spring Boot', 'Kafka', 'PostgreSQL', 'AWS', 'Leadership', 'Agile'], employers: ['Yonge Street Consulting'], stuffed: true },
  { name: 'Jordan Patell', years: 8, city: 'Toronto', skills: ['Java', 'Spring Boot', 'Kafka', 'PostgreSQL', 'AWS', 'Docker'], employers: ['Harbourfront Systems', 'Queen Street Analytics'], copyOf: 'Jordan Patel' },
];

function resumeLines(p, phone) {
  const lines = [
    p.name,
    `${p.city}, ON  |  ${phone}  |  ${emailFor(p)}`,
    '',
    'SUMMARY',
    `${p.years} years of experience. ${p.stuffed ? 'Java Spring Boot Kafka PostgreSQL AWS expert expert expert.' : 'Reliable, detail-oriented and easy to work with.'}`,
    '',
    'SKILLS',
    p.skills.join(', '),
    '',
    'EXPERIENCE',
  ];
  let year = 2026;
  const per = Math.max(1, Math.floor(p.years / p.employers.length));
  for (const e of p.employers) {
    lines.push(`${e}  ${year - per} - ${year}`);
    lines.push(`- Used ${p.skills.slice(0, 3).join(', ')} every day.`);
    lines.push(`- Worked with a team of ${3 + p.name.length % 6} people.`);
    year -= per;
  }
  lines.push('', 'EDUCATION', 'Ontario college diploma, 2015', '', 'Sample resume for Insyght internal testing. Not a real person.');
  return lines;
}

function emailFor(p) {
  return `${p.name.toLowerCase().replace(/[^a-z]+/g, '.')}@candidates.example`;
}

/** A one-page PDF with plain Helvetica text, enough for the resume reader. */
function pdf(lines) {
  const esc = (s) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const text = ['BT', '/F1 11 Tf', '14 TL', '56 760 Td', ...lines.map((l) => `(${esc(l)}) Tj T*`), 'ET'].join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

const PATH = ['SCREENING', 'SHORTLISTED', 'INTERVIEW_SCHEDULED', 'INTERVIEWED', 'OFFERED'];

async function seedFirm(people) {
  const admin = people[0];
  const riley = people[1];
  const sam = people[2];
  const as = api(admin);
  const asRiley = api(riley);

  const existing = await as('job', 'GET', '/api/v1/jobs?limit=200');
  if (existing.some((j) => j.title === JOBS[0].title)) {
    log('demo firm already has its jobs; leaving data as it is');
    return existing;
  }

  const clients = [];
  for (const c of CLIENTS) {
    clients.push(await as('job', 'POST', '/api/v1/clients', { ...c, status: 'ACTIVE', ownerUserId: riley.id }));
  }
  log(`${clients.length} clients`);

  const jobs = [];
  for (const j of JOBS) {
    const { client, ...body } = j;
    const job = await as('job', 'POST', '/api/v1/jobs', { ...body, currencyCode: 'CAD' });
    await as('job', 'POST', `/api/v1/jobs/${job.id}/publish`);
    jobs.push({ ...job, clientId: clients[client].id });
  }
  log(`${jobs.length} jobs, published`);

  const batch = `demo-seed-${new Date().toISOString().slice(0, 10)}`;
  const profiles = new Map();
  for (const [i, p] of PEOPLE.entries()) {
    const twin = p.copyOf ? PEOPLE.find((x) => x.name === p.copyOf) : null;
    const phone = twin ? `416-555-01${String(PEOPLE.indexOf(twin)).padStart(2, '0')}` : `416-555-01${String(i).padStart(2, '0')}`;
    const form = new FormData();
    form.set('fullName', p.name);
    form.set('email', emailFor(p));
    form.set('phone', phone);
    form.set('city', p.city);
    form.set('region', 'ON');
    form.set('country', 'CA');
    form.set('headline', `${p.skills[0]} professional, ${p.years} years`);
    form.set('batch', batch);
    form.set('resume', new Blob([pdf(resumeLines(twin ? { ...twin, name: p.name } : p, phone))], { type: 'application/pdf' }), `${p.name.replace(/ /g, '_')}.pdf`);
    const r = await as('candidate', 'POST', '/api/v1/imports/candidates', null, { form });
    profiles.set(p.name, r);
  }
  log(`${profiles.size} candidates imported with PDF resumes`);

  let apps = 0;
  const byStage = {};
  for (const p of PEOPLE) {
    if (p.job === undefined) continue;
    const imported = profiles.get(p.name);
    const profileId = imported.candidateProfileId ?? imported.profileId ?? imported.id;
    const app = await as('application', 'POST', '/api/v1/applications', {
      jobId: jobs[p.job].id,
      candidateProfileId: profileId,
      resumeIdUsed: imported.resumeId ?? undefined,
    });
    apps++;
    for (const step of PATH) {
      if (PATH.indexOf(step) > PATH.indexOf(p.stage)) break;
      if (p.stage === 'APPLIED') break;
      await asRiley('application', 'POST', `/api/v1/applications/${app.id}/status`, { to: step });
    }
    (byStage[p.stage] ??= []).push({ app, job: jobs[p.job], person: p });
  }
  log(`${apps} applications across APPLIED, SCREENING, SHORTLISTED, INTERVIEW_SCHEDULED and OFFERED`);

  // A submittal waiting for approval in the Review queue.
  const short = byStage.SHORTLISTED?.[0];
  if (short) {
    await asRiley('application', 'POST', '/api/v1/submittals', {
      applicationId: short.app.id,
      clientId: short.job.clientId,
      channel: 'EMAIL',
      billRate: 95,
      ownerUserId: riley.id,
    });
    log('1 submittal waiting for approval');
  }

  // An interview loop on the Java job and one interview tomorrow with a panel.
  try {
    const rubric = { 1: 'No real example', 2: 'Some, with gaps', 3: 'Clear, worked example', 4: 'Deep, and can teach it' };
    const kit = await as('application', 'POST', '/api/v1/interview-kits', {
      jobId: jobs[0].id,
      name: 'Technical interview',
      interviewType: 'VIDEO',
      durationMinutes: 60,
      focusAreas: [
        { key: 'java-spring', name: 'Java and Spring Boot', description: 'A service they built end to end.', questions: ['Walk me through a service you built.'], rubric },
        { key: 'event-design', name: 'Event-driven design', description: 'Kafka consumers, retries and ordering.', questions: ['How do you handle a poison message?'], rubric },
      ],
    });
    const iv = byStage.INTERVIEW_SCHEDULED?.[0];
    if (iv) {
      const start = new Date(Date.now() + 24 * 3600 * 1000);
      start.setUTCHours(15, 0, 0, 0);
      const interview = await asRiley('application', 'POST', '/api/v1/interviews', {
        applicationId: iv.app.id,
        type: 'VIDEO',
        scheduledStart: start.toISOString(),
        scheduledEnd: new Date(start.getTime() + 3600 * 1000).toISOString(),
        meetingUrl: 'https://meet.example/insyght-demo',
        kitId: kit?.id,
      });
      await asRiley('application', 'PUT', `/api/v1/interviews/${interview.id}/panel`, { userIds: [riley.id, sam.id] });
      log('1 interview kit and 1 interview tomorrow with a 2-person panel');
    }
  } catch (e) {
    log(`interview seed skipped: ${e.message}`);
  }
  return jobs;
}

// ------------------------------------------------------------------ main

const people = await seedKeycloak();
console.log('Tester sign-ins (password: TESTER_PASSWORD in infra/test-env/.env):');
for (const p of people) console.log(`  ${p.username.padEnd(18)} ${p.note}`);
seedDirectory(people);
console.log(`Demo firm: ${FIRM_NAME}`);
const jobs = await seedFirm(people);
const portal = (env.PUBLIC_PORTAL_URL ?? 'http://localhost:3000').replace(/\/$/, '');
console.log('Apply links:');
for (const j of jobs.filter((x) => JOBS.some((y) => y.title === x.title))) console.log(`  ${j.title.padEnd(28)} ${portal}/apply/${j.id}`);
