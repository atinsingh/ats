'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { AppShell, type CommandItem, type NavItem } from '@jobocate/ui';

// IATS-257: daily work sits on the rail; everything else is one click away under More and in ⌘K.
const NAV: NavItem[] = [
  { href: '/recruiter/today', label: 'Today', icon: 'home', section: 'rail' },
  { href: '/recruiter/desk', label: 'My desk', icon: 'briefcase', section: 'rail' },
  { href: '/recruiter/applications', label: 'Applications', icon: 'review', section: 'rail' },
  { href: '/recruiter/review', label: 'Approvals', icon: 'check', section: 'rail' },
  { href: '/recruiter/inbox', label: 'Inbox', icon: 'inbox', section: 'rail' },
  { href: '/recruiter/jobs', label: 'Jobs', icon: 'briefcase', section: 'rail' },
  { href: '/recruiter/candidates', label: 'Candidates', icon: 'users', section: 'rail' },
  { href: '/recruiter/interviews', label: 'Interviews', icon: 'calendar', section: 'rail' },
  { href: '/recruiter/submittals', label: 'Submittals', icon: 'send', section: 'rail' },
  { href: '/recruiter/clients', label: 'Clients', icon: 'building', section: 'rail' },
  { href: '/recruiter/reports', label: 'Reports', icon: 'chart', section: 'rail' },
  { href: '/recruiter/pipeline', label: 'Pipeline', icon: 'columns', section: 'Hiring' },
  { href: '/recruiter/talent', label: 'Talent search', icon: 'search', section: 'Hiring' },
  { href: '/recruiter/trust', label: 'Trust review', icon: 'alert', section: 'Hiring' },
  { href: '/recruiter/screens', label: 'AI screens', icon: 'phone', section: 'Hiring' },
  { href: '/recruiter/sequences', label: 'Sequences', icon: 'repeat', section: 'Hiring' },
  { href: '/recruiter/placements', label: 'Placements', icon: 'handshake', section: 'Hiring' },
  { href: '/recruiter/vms', label: 'VMS orders', icon: 'briefcase', section: 'Hiring' },
  { href: '/recruiter/checks', label: 'Background checks', icon: 'check', section: 'Hiring' },
  { href: '/recruiter/import', label: 'Import', icon: 'upload', section: 'Hiring' },
  { href: '/recruiter/sourcing', label: 'Client sourcing', icon: 'target', section: 'Business' },
  { href: '/recruiter/dashboard', label: 'Dashboard', icon: 'dashboard', section: 'Business' },
  { href: '/recruiter/agency', label: 'Agency view', icon: 'network', section: 'Business' },
  { href: '/recruiter/agents', label: 'AI Employees', icon: 'bot', section: 'Business' },
  { href: '/recruiter/privacy', label: 'Privacy', icon: 'check', section: 'Admin' },
  { href: '/recruiter/activity', label: 'Activity log', icon: 'history', section: 'Admin' },
  {
    href: '/recruiter/settings',
    label: 'Settings',
    icon: 'settings',
    section: 'rail',
    footer: true,
  },
];

const KEYWORDS: Record<string, string[]> = {
  '/recruiter/desk': ['my orders', 'workload', 'next action', 'aging', 'desk'],
  '/recruiter/talent': ['boolean', 'search string', 'x-ray', 'linkedin', 'sourcing', 'shortlist'],
  '/recruiter/sequences': ['follow-up', 'templates', 'drip', 'cadence', 'outreach', 'casl'],
  '/recruiter/agency': ['manager', 'desks', 'team', 'firm', 'ai policy', 'territory'],
  '/recruiter/activity': ['audit', 'history', 'log', 'overrides', 'compliance', 'who did what'],
  '/recruiter/today': ['home', 'today', 'priorities', 'overview', 'start'],
  '/recruiter/candidates': ['people', 'talent', 'resumes', 'profiles'],
  '/recruiter/review': ['approvals', 'approve', 'proposals', 'agents', 'review queue', 'drafts'],
  '/recruiter/applications': [
    'needs review',
    'applicants',
    'resumes',
    'screen',
    'review',
    'queue',
    'evidence',
  ],
  '/recruiter/trust': ['fraud', 'trust score', 'fake', 'copied resume', 'duplicate', 'identity'],
  '/recruiter/jobs': ['requisitions', 'roles', 'openings'],
  '/recruiter/pipeline': ['applicants', 'candidates', 'stages'],
  '/recruiter/clients': ['companies', 'accounts', 'customers', 'msa', 'territory'],
  '/recruiter/sourcing': ['prospects', 'leads', 'business development', 'pitch', 'intro'],
  '/recruiter/inbox': ['messages', 'email', 'sms', 'replies', 'conversations'],
  '/recruiter/interviews': ['schedule', 'calendar', 'feedback', 'screening', 'invite'],
  '/recruiter/vms': ['beeline', 'fieldglass', 'vectorvms', 'requisitions', 'rate cap', 'msp'],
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
      renderLink={({ children: label, onClick, ...props }) => (
        <Link {...props} onClick={onClick} prefetch={false}>
          {label}
        </Link>
      )}
    >
      {children}
    </AppShell>
  );
}
