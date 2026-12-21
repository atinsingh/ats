import Link from 'next/link';
import type { ReactNode } from 'react';
import { RecruiterAppShell } from './RecruiterAppShell';
import { Alert, AlertTitle, Badge, Button, type BadgeProps } from '@jobocate/ui';

/** The header and the work under it share one left edge and one widest line. */
const MEASURE = 'max-w-[75rem]';

const PAGE_TITLE = 'text-balance text-display';
const HERO_TITLE = 'text-body text-muted-foreground';

/**
 * Page frame (IATS-257): one consistent header (title, one line of context, actions on the right)
 * and a work area. No greeting, no hero. "New job" lives on the Jobs pages and in ⌘K, not on
 * every screen.
 */
export function RecruiterShell({
  title,
  subtitle,
  actions,
  newJob = false,
  width = 'standard',
  hero = false,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  /** Show the New job button (Jobs pages). */
  newJob?: boolean;
  /** "full" for workspaces that use the whole width. */
  width?: 'standard' | 'full';
  /** The page opens with its own headline, so the title steps back to one quiet line. */
  hero?: boolean;
  children: ReactNode;
}) {
  return (
    <RecruiterAppShell signOut={Boolean(process.env.RECRUITER_OIDC_ISSUER)}>
      <main className={width === 'full' ? 'flex min-h-dvh flex-col' : ''}>
        <header className={`px-4 pb-1 pt-8 ${width === 'full' ? 'sm:px-6' : 'sm:px-8'}`}>
          <div
            className={
              'flex flex-wrap items-center justify-between gap-x-4 gap-y-2 ' +
              (width === 'full' ? '' : MEASURE)
            }
          >
            <div className="min-w-0">
              <h1 className={hero ? HERO_TITLE : PAGE_TITLE}>{title}</h1>
              {subtitle ? (
                <p className="mt-1 max-w-3xl text-body text-muted-foreground">{subtitle}</p>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {actions}
              {newJob ? (
                <Button asChild>
                  <Link href="/recruiter/jobs/new">New job</Link>
                </Button>
              ) : null}
            </div>
          </div>
        </header>
        {width === 'full' ? (
          <div className="flex min-h-0 flex-1 flex-col">{children}</div>
        ) : (
          <div className="px-4 py-5 sm:px-8">
            <div className={MEASURE}>{children}</div>
          </div>
        )}
      </main>
    </RecruiterAppShell>
  );
}

export function MissingConfig({ envName, example }: { envName: string; example?: string }) {
  return (
    <Alert variant="warning" className="rounded-xl border border-warning/40 p-4">
      <AlertTitle>Backend not connected</AlertTitle>
      <p>
        Set <code className="rounded bg-card px-1">{envName}</code>
        {example ? (
          <>
            {' '}
            (e.g. <code className="rounded bg-card px-1">{example}</code>)
          </>
        ) : null}{' '}
        and reload to use this screen.
      </p>
    </Alert>
  );
}

export function ErrorBanner({ message }: { message: string }) {
  return (
    <Alert variant="destructive" className="rounded-xl p-4">
      {message}
    </Alert>
  );
}

export function EmptyState({
  title,
  hint,
  cta,
}: {
  title: string;
  hint?: string;
  cta?: ReactNode;
}) {
  return (
    <div className="rounded-xl bg-secondary p-10 text-center text-muted-foreground">
      <p className="text-base font-semibold text-foreground">{title}</p>
      {hint ? <p className="mt-2 text-sm text-muted-foreground">{hint}</p> : null}
      {cta ? <div className="mt-4 flex justify-center">{cta}</div> : null}
    </div>
  );
}

const STATUS_TONE: Record<string, BadgeProps['variant']> = {
  PUBLISHED: 'success',
  APPLIED: 'info',
  INTERVIEW_SCHEDULED: 'warning',
  INTERVIEWED: 'warning',
  OFFERED: 'success',
  HIRED: 'success',
  REJECTED: 'danger',
};

export function StatusPill({ status }: { status: string }) {
  return (
    <Badge variant={STATUS_TONE[status] ?? 'secondary'} className="capitalize">
      {status.replace('_', ' ').toLowerCase()}
    </Badge>
  );
}

/** Older and newer pages of a list too long for one screen. Counts pages from 1. */
export function Pager({
  page,
  more,
  href,
}: {
  page: number;
  more: boolean;
  href: (page: number) => string;
}) {
  if (page === 1 && !more) return null;
  return (
    <nav aria-label="Pages" className="mt-4 flex items-center gap-3 text-small">
      {page > 1 ? (
        <Button asChild variant="outline" size="sm">
          <Link href={href(page - 1)}>Newer jobs</Link>
        </Button>
      ) : null}
      <span className="text-muted-foreground">Page {page}</span>
      {more ? (
        <Button asChild variant="outline" size="sm">
          <Link href={href(page + 1)}>Older jobs</Link>
        </Button>
      ) : null}
    </nav>
  );
}
