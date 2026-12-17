import Link from 'next/link';
import type { ReactNode } from 'react';
import { RecruiterAppShell } from './RecruiterAppShell';
import { Alert, AlertTitle, Badge, Button, type BadgeProps } from '@jobocate/ui';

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
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  /** Show the New job button (Jobs pages). */
  newJob?: boolean;
  /** "full" for workspaces that use the whole width. */
  width?: 'standard' | 'full';
  children: ReactNode;
}) {
  return (
    <RecruiterAppShell>
      <main className={width === 'full' ? 'flex min-h-dvh flex-col' : ''}>
        <header className="border-b border-border/70 px-4 py-3 sm:px-6">
          <div
            className={
              'flex flex-wrap items-center justify-between gap-x-4 gap-y-2 ' +
              (width === 'full' ? '' : 'mx-auto max-w-6xl')
            }
          >
            <div className="min-w-0">
              <h1 className="truncate text-title">{title}</h1>
              {subtitle ? <p className="truncate text-small text-muted-foreground">{subtitle}</p> : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {actions}
              {newJob ? (
                <Button asChild>
                  <Link href="/recruiter/jobs/new">New job</Link>
                </Button>
              ) : null}
              {process.env.RECRUITER_OIDC_ISSUER ? (
                // A plain link: sign-out is a server route that clears the session and ends Keycloak's.
                <Button asChild variant="ghost">
                  <a href="/auth/logout">Sign out</a>
                </Button>
              ) : null}
            </div>
          </div>
        </header>
        {width === 'full' ? (
          <div className="flex min-h-0 flex-1 flex-col">{children}</div>
        ) : (
          <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">{children}</div>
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
    <div className="rounded-xl border border-dashed border-input bg-card p-10 text-center text-muted-foreground">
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
    <Badge
      variant={STATUS_TONE[status] ?? 'secondary'}
      className="rounded-sm font-semibold capitalize"
    >
      {status.replace('_', ' ').toLowerCase()}
    </Badge>
  );
}
