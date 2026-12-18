import { loadWorkspace } from '../../../../lib/applications/load';
import { applyState, parseState, stageLabel } from '../../../../lib/applications/queue';
import { csvCell } from '../../../../lib/applications/csv';
import { readRecruiterConfig } from '../../../../lib/recruiter-config';

export const dynamic = 'force-dynamic';

/**
 * CSV of the queue exactly as filtered on screen (IATS-257). Queue fields only: no resume text,
 * notes or questions leave through this route. Identity and firm come from the server-side config.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const state = parseState(Object.fromEntries(url.searchParams));
  const cfg = await readRecruiterConfig();
  if (!cfg.applicationServiceUrl || !cfg.jobServiceUrl || !cfg.candidateServiceUrl) {
    return new Response('Not configured', { status: 503 });
  }
  const data = await loadWorkspace(cfg, state.jobId);
  if (!data.job) return new Response('Job not found', { status: 404 });
  const rows = applyState(data.rows, state);
  const header = ['Name', 'City', 'Stage', 'Applied', 'Requirements verified', 'Questions to ask', 'Not shown', 'Resume read'];
  const lines = [header, ...rows.map((r) => [
    r.name,
    r.city ?? '',
    stageLabel(r.stage),
    r.appliedAt.slice(0, 10),
    String(r.verified),
    String(r.clarify),
    String(r.notShown),
    r.parserStatus === 'PARSED' ? 'Yes' : 'No',
  ])].map((l) => l.map(csvCell).join(','));
  const slug = data.job.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'job';
  return new Response(lines.join('\r\n') + '\r\n', {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${slug}-applications.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
