'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { AppShell, type CommandItem, type NavItem } from '@jobocate/ui';

// IATS-257: daily work sits on the rail; everything else is one click away under More and in ⌘K.
const NAV: NavItem[] = [
  { href: '/recruiter/today', label: 'Today', icon: 'home', section: 'rail' },
  { href: '/recruiter/ai-recruiter', label: 'AI Recruiter', icon: 'bot', section: 'rail' },
  { href: '/recruiter/applications', label: 'Applications', icon: 'review', section: 'rail' },
  { href: '/recruiter/review', label: 'Approvals', icon: 'check', section: 'rail' },
  { href: '/recruiter/jobs', label: 'Jobs', icon: 'briefcase', section: 'rail' },
  { href: '/recruiter/candidates', label: 'Candidates', icon: 'users', section: 'rail' },
  { href: '/recruiter/talent', label: 'Talent search', icon: 'search', section: 'rail' },
  { href: '/recruiter/interviews', label: 'Interviews', icon: 'calendar', section: 'rail' },
  { href: '/recruiter/submittals', label: 'Submittals', icon: 'send', section: 'rail' },
  { href: '/recruiter/clients', label: 'Clients', icon: 'building', section: 'rail' },
  { href: '/recruiter/reports', label: 'Reports', icon: 'chart', section: 'Business' },
  { href: '/recruiter/pipeline', label: 'Pipeline', icon: 'columns', section: 'Hiring' },
  { href: '/recruiter/trust', label: 'Trust review', icon: 'alert', section: 'Hiring' },
  { href: '/recruiter/placements', label: 'Placements', icon: 'handshake', section: 'Hiring' },
  { href: '/recruiter/vms', label: 'VMS orders', icon: 'briefcase', section: 'Hiring' },
  { href: '/recruiter/checks', label: 'Background checks', icon: 'check', section: 'Hiring' },
  { href: '/recruiter/import', label: 'Import', icon: 'upload', section: 'Hiring' },
  { href: '/recruiter/agency', label: 'Agency view', icon: 'network', section: 'Business' },
  { href: '/recruiter/privacy', label: 'Privacy', icon: 'check', section: 'Admin' },
  { href: '/recruiter/activity', label: 'Activity log', icon: 'history', section: 'Admin' },
  {
    href: '/recruiter/desk',
    label: 'My desk',
    icon: 'dashboard',
    section: 'Samples, not live yet',
  },
  { href: '/recruiter/inbox', label: 'Inbox', icon: 'inbox', section: 'Samples, not live yet' },
  {
    href: '/recruiter/screens',
    label: 'AI screens',
    icon: 'phone',
    section: 'Samples, not live yet',
  },
  {
    href: '/recruiter/sequences',
    label: 'Sequences',
    icon: 'repeat',
    section: 'Samples, not live yet',
  },
  {
    href: '/recruiter/sourcing',
    label: 'Client sourcing',
    icon: 'target',
    section: 'Samples, not live yet',
  },
  {
    href: '/recruiter/agents',
    label: 'AI Employees preview',
    icon: 'bot',
    section: 'Samples, not live yet',
  },
  {
    href: '/recruiter/settings',
    label: 'Settings',
    icon: 'settings',
    section: 'rail',
    footer: true,
  },
];

const SIGN_OUT = '/auth/logout';
const NAV_SIGNED_IN: NavItem[] = [
  ...NAV,
  { href: SIGN_OUT, label: 'Sign out', icon: 'arrow-right', section: 'rail', footer: true },
];

const KEYWORDS: Record<string, string[]> = {
  '/recruiter/desk': ['my orders', 'workload', 'next action', 'aging', 'desk'],
  '/recruiter/talent': ['boolean', 'search string', 'x-ray', 'linkedin', 'sourcing', 'shortlist'],
  '/recruiter/sequences': ['follow-up', 'templates', 'drip', 'cadence', 'outreach', 'casl'],
  '/recruiter/agency': ['manager', 'desks', 'team', 'firm', 'ai policy', 'territory'],
  '/recruiter/activity': ['audit', 'history', 'log', 'overrides', 'compliance', 'who did what'],
  '/recruiter/ai-recruiter': ['agent', 'ai', 'who to call', 'chase', 'outreach', 'find people'],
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
    id: 'client-replies',
    label: 'Client replies',
    href: '/recruiter/submittals/replies',
    icon: 'inbox',
    group: 'Go to',
    keywords: ['replies', 'decisions', 'client email', 'interview', 'pass', 'forwarded', 'phone'],
  },
  {
    id: 'mail-domain',
    label: 'Agency mail domain',
    href: '/recruiter/settings/mail-domain',
    icon: 'send',
    group: 'Go to',
    keywords: ['dkim', 'spf', 'dmarc', 'dns', 'domain', 'sending', 'reply address'],
  },
  {
    id: 'erasure-review',
    label: 'Mail to check after an erasure',
    href: '/recruiter/settings/erasure-review',
    icon: 'check',
    group: 'Go to',
    keywords: ['erasure', 'erase', 'gdpr', 'right to be forgotten', 'redact', 'privacy', 'mail'],
  },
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
export function RecruiterAppShell({
  children,
  signOut = false,
}: {
  children: ReactNode;
  /** Sign-in is on, so offer the way out. */
  signOut?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  return (
    <AppShell
      product="Recruiter"
      homeHref="/recruiter/today"
      nav={signOut ? NAV_SIGNED_IN : NAV}
      currentPath={pathname}
      commands={COMMANDS}
      onNavigate={(href) => router.push(href)}
      renderLink={({ children: label, onClick, ...props }) =>
        props.href === SIGN_OUT ? (
          // A server route that clears the session and ends Keycloak's, so not a client-side move.
          <a {...props}>{label}</a>
        ) : (
          <Link {...props} onClick={onClick} prefetch={false}>
            {label}
          </Link>
        )
      }
    >
      {children}
    </AppShell>
  );
}
