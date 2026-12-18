'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { AppShell, type CommandItem, type NavItem } from '@jobocate/ui';

const NAV: NavItem[] = [
  { href: '/recruiter/today', label: 'Command center', icon: 'home' },
  { href: '/recruiter/review', label: 'Review queue', icon: 'review' },
  { href: '/recruiter/trust', label: 'Trust review', icon: 'check' },
  { href: '/recruiter/inbox', label: 'Inbox', icon: 'inbox' },
  { href: '/recruiter/dashboard', label: 'Dashboard', icon: 'dashboard' },
  { href: '/recruiter/jobs', label: 'Jobs', icon: 'briefcase' },
  { href: '/recruiter/pipeline', label: 'Pipeline', icon: 'columns' },
  { href: '/recruiter/talent', label: 'Talent search', icon: 'search' },
  { href: '/recruiter/candidates', label: 'Candidates', icon: 'users' },
  { href: '/recruiter/import', label: 'Import', icon: 'upload' },
  { href: '/recruiter/sequences', label: 'Sequences', icon: 'repeat' },
  { href: '/recruiter/submittals', label: 'Submittals', icon: 'send' },
  { href: '/recruiter/interviews', label: 'Interviews', icon: 'calendar' },
  { href: '/recruiter/screens', label: 'AI screens', icon: 'phone' },
  { href: '/recruiter/placements', label: 'Placements', icon: 'handshake' },
  { href: '/recruiter/clients', label: 'Clients', icon: 'building' },
  { href: '/recruiter/sourcing', label: 'Client sourcing', icon: 'target' },
  { href: '/recruiter/reports', label: 'Reports', icon: 'chart' },
  { href: '/recruiter/agents', label: 'AI Employees', icon: 'bot' },
  { href: '/recruiter/checks', label: 'Background checks', icon: 'check' },
  { href: '/recruiter/privacy', label: 'Privacy', icon: 'check' },
  { href: '/recruiter/activity', label: 'Activity log', icon: 'history' },
  { href: '/recruiter/agency', label: 'Agency view', icon: 'network' },
  { href: '/recruiter/settings', label: 'Settings', icon: 'settings' },
];

const KEYWORDS: Record<string, string[]> = {
  '/recruiter/talent': ['boolean', 'search string', 'x-ray', 'linkedin', 'sourcing', 'shortlist'],
  '/recruiter/sequences': ['follow-up', 'templates', 'drip', 'cadence', 'outreach', 'casl'],
  '/recruiter/agency': ['manager', 'desks', 'team', 'firm', 'ai policy', 'territory'],
  '/recruiter/activity': ['audit', 'history', 'log', 'overrides', 'compliance', 'who did what'],
  '/recruiter/today': ['home', 'today', 'priorities', 'overview', 'start'],
  '/recruiter/candidates': ['people', 'talent', 'resumes', 'profiles'],
  '/recruiter/review': ['approvals', 'approve', 'proposals', 'agents'],
  '/recruiter/trust': ['fraud', 'trust score', 'fake', 'copied resume', 'duplicate', 'identity'],
  '/recruiter/jobs': ['requisitions', 'roles', 'openings'],
  '/recruiter/pipeline': ['applicants', 'candidates', 'stages'],
  '/recruiter/clients': ['companies', 'accounts', 'customers', 'msa', 'territory'],
  '/recruiter/sourcing': ['prospects', 'leads', 'business development', 'pitch', 'intro'],
  '/recruiter/inbox': ['messages', 'email', 'sms', 'replies', 'conversations'],
  '/recruiter/interviews': ['schedule', 'calendar', 'feedback', 'screening', 'invite'],
  '/recruiter/screens': ['phone screen', 'first round', 'voice', 'call', 'transcript'],
  '/recruiter/placements': ['contractors', 'assignments', 'extensions', 'redeploy', 'margin'],
  '/recruiter/reports': ['analytics', 'funnel', 'metrics', 'cost per start', 'export'],
  '/recruiter/checks': [
    'background check',
    'screening',
    'certn',
    'criminal record',
    'adverse action',
    'consent',
  ],
  '/recruiter/privacy': [
    'access request',
    'deletion',
    'erase',
    'retention',
    'gdpr',
    'pipeda',
    'law 25',
  ],
  '/recruiter/agents': [
    'agents',
    'ai recruiter',
    'ai bd rep',
    'automation',
    'autonomy',
    'runs',
    'ai policy',
    'pause',
    'morning digest',
  ],
  '/recruiter/settings': ['connections', 'integrations', 'out of office', 'mailbox', 'preferences'],
  '/recruiter/submittals': ['submissions', 'clients', 'follow-up', 'vms'],
};

const COMMANDS: CommandItem[] = [
  ...NAV.map((n) => ({
    id: n.href,
    label: n.label,
    href: n.href,
    icon: n.icon,
    group: 'Go to',
    keywords: KEYWORDS[n.href],
  })),
  {
    id: 'new-job',
    label: 'New job',
    href: '/recruiter/jobs/new',
    icon: 'plus',
    group: 'Create',
    keywords: ['create', 'requisition', 'post'],
  },
];

/** Client wrapper that binds the shared AppShell to Next routing. */
export function RecruiterAppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  return (
    <AppShell
      product="Recruiter"
      homeHref="/recruiter/today"
      nav={NAV}
      currentPath={pathname}
      commands={COMMANDS}
      onNavigate={(href) => router.push(href)}
      renderLink={({ children: label, ...props }) => (
        <Link {...props} prefetch={false}>
          {label}
        </Link>
      )}
    >
      {children}
    </AppShell>
  );
}
