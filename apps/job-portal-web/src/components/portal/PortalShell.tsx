import Link from 'next/link';
import { BrandSymbol } from '@jobocate/ui';

/** The portal's focus ring. */
export const FOCUS =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-jobocate-ink';

/** Public job pages: brand header, an open band of white for the page's main thing, then the content. */
export function PortalShell({
  band,
  children,
}: {
  band?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-dvh bg-white text-jobocate-ink">
      <div>
        <header className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 sm:px-6">
          <Link
            href="/"
            className={`flex min-h-11 items-center gap-2.5 text-lg font-bold ${FOCUS}`}
          >
            <BrandSymbol className="size-8" />
            Insyght
          </Link>
          <nav aria-label="Main" className="flex gap-5 text-sm font-medium">
            <Link
              href="/jobs"
              aria-current="page"
              className={`flex min-h-11 items-center underline decoration-1 underline-offset-8 ${FOCUS}`}
            >
              Browse jobs
            </Link>
            <Link
              href="/candidate/applications"
              className={`flex min-h-11 items-center hover:underline ${FOCUS}`}
            >
              My applications
            </Link>
          </nav>
        </header>
        {band ? (
          <div className="mx-auto max-w-6xl px-4 pb-6 pt-8 sm:px-6 sm:pt-12">{band}</div>
        ) : null}
      </div>
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">{children}</main>
    </div>
  );
}
