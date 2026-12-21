import Link from 'next/link';

const tabs = [
  { href: '/candidate/profile', label: 'Profile' },
  { href: '/candidate/resumes', label: 'Resumes' },
  { href: '/candidate/applications', label: 'Applications' },
  { href: '/candidate/saved-jobs', label: 'Saved jobs' },
  { href: '/candidate/ai-tools', label: 'AI tools' },
];

export default function CandidateLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-white text-jobocate-ink">
      <header className="border-b border-jobocate-line/60 bg-white/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link href="/" className="text-lg font-bold tracking-tight text-jobocate-action">
            Insyght
          </Link>
          <nav className="flex gap-2 text-sm font-medium text-slate-700" aria-label="Candidate">
            <Link href="/jobs" className="rounded-md px-3 py-2 hover:bg-jobocate-soft">
              Browse jobs
            </Link>
            <Link
              href="/candidate/applications"
              className="rounded-md px-3 py-2 hover:bg-jobocate-soft"
            >
              My applications
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <h1 className="text-[28px] font-semibold leading-9 tracking-[-0.017em]">My account</h1>
        <p className="mt-1 text-sm text-jobocate-muted">
          Manage your profile, resumes, applications, and saved jobs.
        </p>

        <nav
          className="mt-6 flex flex-wrap gap-1 rounded-xl bg-jobocate-soft p-1"
          aria-label="Candidate sections"
        >
          {tabs.map((tab) => (
            <Link
              key={tab.href}
              href={tab.href}
              className="rounded-full px-4 py-2 text-sm font-medium text-slate-700 hover:bg-white aria-[current=page]:bg-jobocate-action aria-[current=page]:text-white"
            >
              {tab.label}
            </Link>
          ))}
        </nav>

        <div className="mt-6">{children}</div>
      </main>
    </div>
  );
}
