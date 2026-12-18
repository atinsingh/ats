import Link from 'next/link';
import type { ReactNode } from 'react';
import { RecruiterAppShell } from './RecruiterAppShell';
import { Alert, AlertTitle, Badge, Button, type BadgeProps } from '@jobocate/ui';

export function RecruiterShell({
  title,
  subtitle,
  actions,
  hideNewJob = false,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  /** Hide the New job button, e.g. on the New job page itself. */
  hideNewJob?: boolean;
  children: ReactNode;
}) {
  return (
    <RecruiterAppShell>
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 md:py-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-[28px] leading-9 tracking-tight sm:text-[32px] sm:leading-10">
              {title}
            </h1>
            {subtitle ? <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p> : null}
          </div>
          <div className="flex flex-wrap gap-2">
            {actions}
            {hideNewJob ? null : (
              <Button asChild>
                <Link href="/recruiter/jobs/new">New job</Link>
              </Button>
            )}
            {process.env.RECRUITER_OIDC_ISSUER ? (
              // A plain link: sign-out is a server route that clears the session and ends Keycloak's.
              <Button asChild variant="outline">
                <a href="/auth/logout">Sign out</a>
              </Button>
            ) : null}
          </div>
        </div>
        <div className="mt-6">{children}</div>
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
