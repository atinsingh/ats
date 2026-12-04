import { expect, test, type Page } from '@playwright/test';

import { api, signIn } from '../support/auth';
import { PORTAL_URL } from '../support/env';
import { docx, pdf, resumeLines, uniq } from '../support/files';

type Job = { id: string; title: string };

async function javaJob(page: Page): Promise<Job> {
  const jobs = JSON.parse((await api(page, 'GET', '/api/svc/job/api/v1/jobs')).body) as Job[];
  const job = jobs.find((j) => j.title === 'Senior Java Developer');
  if (!job) throw new Error('seeded job missing; run scripts/test-env/up.sh');
  return job;
}

async function applyAs(page: Page, jobId: string, name: string, file: { name: string; mimeType: string; buffer: Buffer }) {
  await page.goto(`${PORTAL_URL}/apply/${jobId}`);
  await expect(page.getByRole('heading', { name: /Senior Java Developer/ })).toBeVisible();
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Email').fill(`${name.toLowerCase().replace(/[^a-z]+/g, '.')}@candidates.example`);
  await page.getByLabel(/Resume/).setInputFiles(file);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: /apply|send/i }).click();
}

test.describe('resume intake through the apply link', () => {
  test('the job page shows the apply link to share', async ({ page }) => {
    await signIn(page, 'riley.recruiter');
    const job = await javaJob(page);
    await page.goto(`/recruiter/jobs/${job.id}`);
    await expect(page.getByLabel('Apply link')).toHaveValue(`${PORTAL_URL}/apply/${job.id}`);
    // Codes read as words.
    await expect(page.getByText('Contract', { exact: true })).toBeVisible();
    await expect(page.getByText('CONTRACT', { exact: true })).toHaveCount(0);
  });

  for (const kind of ['PDF', 'Word'] as const) {
    test(`a ${kind} resume lands in the vault and on the job`, async ({ page, browser }) => {
      await signIn(page, 'riley.recruiter');
      const job = await javaJob(page);
      const name = `Elliot ${kind === 'PDF' ? 'Pdf' : 'Word'}${uniq()}`;
      const lines = resumeLines(name, 'x@candidates.example', ['Java', 'Spring Boot', 'Kafka', 'PostgreSQL'], 7);
      const file =
        kind === 'PDF'
          ? { name: 'resume.pdf', mimeType: 'application/pdf', buffer: pdf(lines) }
          : {
              name: 'resume.docx',
              mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              buffer: docx(lines),
            };

      // The candidate applies in their own browser, signed out.
      const candidate = await (await browser.newContext()).newPage();
      await applyAs(candidate, job.id, name, file);
      const limited = candidate.getByText(/Too many applications from here/);
      await expect(candidate.getByText(/thank|received|sent/i).first().or(limited)).toBeVisible();
      // The portal limits applications per address; several runs in a row from one machine reach it.
      const wasLimited = (await limited.count()) > 0;
      await candidate.context().close();
      test.skip(wasLimited, 'the apply rate limit was reached by earlier runs from this machine; wait a few minutes');

      // The recruiter sees the new person, by name, on the job.
      await expect(async () => {
        await page.goto(`/recruiter/jobs/${job.id}/applications?view=list`);
        await expect(page.getByRole('link', { name, exact: true })).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 60_000 });

      // The worker read the resume: Fit has skills from the file.
      await expect(async () => {
        await page.reload();
        const row = page.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) });
        // The resume was read and scored against the job, and the source reads as words.
        await expect(row).toContainText(/Fit \d+/, { timeout: 3_000 });
        await expect(row).toContainText('Apply link');
      }).toPass({ timeout: 90_000 });
    });
  }

  test('a keyword-stuffed resume gets a Trust flag, never a quiet top rank', async ({ page, browser }) => {
    await signIn(page, 'riley.recruiter');
    const job = await javaJob(page);
    const name = `Stuffed ${uniq()}`;
    const skills = ['Java', 'Spring Boot', 'Kafka', 'PostgreSQL', 'AWS'];
    const lines = resumeLines(name, 'x@candidates.example', [...skills, ...skills, 'Leadership'], 4);
    lines.splice(4, 0, 'Java Spring Boot Kafka PostgreSQL AWS expert expert expert.');
    const candidate = await (await browser.newContext()).newPage();
    await applyAs(candidate, job.id, name, { name: 'resume.pdf', mimeType: 'application/pdf', buffer: pdf(lines) });
    const limited = candidate.getByText(/Too many applications from here/);
    await expect(candidate.getByText(/thank|received|sent/i).first().or(limited)).toBeVisible();
    const wasLimited = (await limited.count()) > 0;
    await candidate.context().close();
    test.skip(wasLimited, 'the apply rate limit was reached by earlier runs from this machine; wait a few minutes');

    await expect(async () => {
      await page.goto(`/recruiter/jobs/${job.id}/applications?view=list`);
      const row = page.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) });
      await expect(row).toContainText(/Fit \d+/, { timeout: 3_000 });
      await expect(row).toContainText('Trust');
      await expect(row).not.toContainText('no flags', { timeout: 1_000 });
    }).toPass({ timeout: 90_000 });
  });

  test('the apply form refuses a missing consent and a wrong file type', async ({ page }) => {
    await signIn(page, 'riley.recruiter');
    const job = await javaJob(page);
    await page.goto(`${PORTAL_URL}/apply/${job.id}`);
    await page.getByLabel('Full name').fill('Nora Noconsent');
    await page.getByLabel('Email').fill('nora@candidates.example');
    await page.getByLabel(/Resume/).setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
    await page.getByRole('button', { name: /apply|send/i }).click();
    await expect(page.locator('[aria-invalid="true"]').first()).toBeVisible();
  });

  test('the old marketplace apply page forwards to the apply link', async ({ page }) => {
    await signIn(page, 'riley.recruiter');
    const job = await javaJob(page);
    await page.goto(`${PORTAL_URL}/jobs/${job.id}/apply`);
    await expect(page).toHaveURL(`${PORTAL_URL}/apply/${job.id}`);
  });
});
