import type { Metadata } from 'next';
import { isJobId } from '../../../lib/apply/apply';
import { lookupApplyTarget, readApplyServerConfig, type ApplyTarget } from '../../../lib/apply/server';
import { extraNotices } from '../../../lib/apply/notices';
import { ApplyLinkForm } from './apply-link-form';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Apply',
  robots: { index: false },
};

const EMPLOYMENT: Record<string, string> = {
  FULL_TIME: 'Full time',
  PART_TIME: 'Part time',
  CONTRACT: 'Contract',
  TEMPORARY: 'Temporary',
  INTERNSHIP: 'Internship',
};

const REMOTE: Record<string, string> = {
  REMOTE: 'Remote',
  HYBRID: 'Hybrid',
  ONSITE: 'On site',
};

/**
 * The firm's public apply link for one job. Anyone can open it, with no account. A firm can post
 * it on any job board and add ?src=indeed (or another label) to see where applicants came from.
 */
export default async function PublicApplyPage({
  params,
  searchParams,
}: {
  params: Promise<{ jobId: string }>;
  searchParams: Promise<{ src?: string }>;
}) {
  const { jobId } = await params;
  const { src } = await searchParams;
  const cfg = readApplyServerConfig();
  const target: ApplyTarget | null =
    cfg && isJobId(jobId) ? await lookupApplyTarget(cfg, jobId).catch(() => null) : null;

  return (
    <div className="min-h-dvh bg-slate-50 text-jobocate-ink">
      <main className="mx-auto max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
        {!cfg ? (
          <Closed message="Applications are not open on this site yet." />
        ) : !target ? (
          <Closed message="This job is no longer accepting applications." />
        ) : (
          <>
            <header>
              <p className="text-sm font-medium text-slate-500">Apply for</p>
              <h1 className="mt-1 text-[28px] font-semibold leading-9 tracking-[-0.017em]">{target.title}</h1>
              <p className="mt-2 text-sm text-slate-600">
                {[
                  target.location,
                  target.employmentType ? EMPLOYMENT[target.employmentType] ?? null : null,
                  target.remotePolicy ? REMOTE[target.remotePolicy] ?? null : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </header>
            {target.description ? (
              <details className="mt-6 rounded-xl border border-slate-200 bg-white p-4 text-sm">
                <summary className="cursor-pointer font-medium">About the role</summary>
                <p className="mt-3 whitespace-pre-line text-slate-700">{target.description}</p>
              </details>
            ) : null}
            <ApplyLinkForm
              jobId={target.jobId}
              src={src ?? ''}
              notices={extraNotices(target.location)}
            />
          </>
        )}
        <p className="mt-10 text-center text-xs text-slate-600">Powered by Insyght</p>
      </main>
    </div>
  );
}

function Closed({ message }: { message: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center" role="status">
      <h1 className="text-lg font-semibold">{message}</h1>
      <p className="mt-2 text-sm text-slate-600">
        If you were sent this link by a recruiter, ask them for the latest one.
      </p>
    </div>
  );
}
