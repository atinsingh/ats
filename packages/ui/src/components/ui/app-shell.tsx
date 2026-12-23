'use client';

import * as React from 'react';

import { cn } from '../../lib/utils';
import { activeHref, isCommandShortcut, moreSections } from '../../nav';
import { BrandSymbol } from './brand-symbol';
import { CommandMenu, type CommandItem } from './command-menu';
import { Icon, type IconName } from './icon';

export interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  /**
   * Where the item lives (IATS-257). "rail" items sit on the compact rail; anything else is
   * listed under More with its section heading. Every item is also in the command menu.
   */
  section?: 'rail' | string;
  /** Pinned to the bottom of the rail, e.g. Settings. */
  footer?: boolean;
}

export interface LinkRenderProps {
  href: string;
  className?: string;
  'aria-current'?: 'page';
  'aria-label'?: string;
  title?: string;
  onClick?: () => void;
  children: React.ReactNode;
}

export interface AppShellProps {
  /** Product name shown beside the brand mark, e.g. "Recruiter". */
  product: string;
  /** Where the brand mark links to. */
  homeHref: string;
  nav: readonly NavItem[];
  /** The current pathname; the app passes it in so this package stays framework-agnostic. */
  currentPath: string;
  commands: readonly CommandItem[];
  /** Called when a command is chosen. Defaults to a full page navigation. */
  onNavigate?: (href: string) => void;
  /** Render a link, e.g. with next/link. Defaults to a plain <a>. */
  renderLink?: (props: LinkRenderProps) => React.ReactNode;
  children: React.ReactNode;
}

const RAIL_KEY = 'insyght.shell.rail';
/** Screens where every pixel goes to reading: the rail starts compact there. */
const compactByDefault = (path: string) => /\/applications(\/|$)/.test(path);

const defaultLink = ({ children, ...props }: LinkRenderProps) => <a {...props}>{children}</a>;

/**
 * IATS-257 shell: a 64px navigation rail (icons with visible tooltips on hover and focus), a More
 * panel that lists every other area by section, and the ⌘K command menu. On small screens the rail
 * becomes a top bar with a Menu sheet. The page owns the rest of the width.
 */
export function AppShell({
  product,
  homeHref,
  nav,
  currentPath,
  commands,
  onNavigate,
  renderLink = defaultLink,
  children,
}: AppShellProps) {
  const [open, setOpen] = React.useState(false);
  const [more, setMore] = React.useState(false);
  const [shortcut, setShortcut] = React.useState('⌘K');
  // Labelled rail (outside review, packet 3). The person's choice is remembered; until they choose,
  // focused review screens start compact so the resume keeps its width.
  const [wide, setWide] = React.useState(true);
  React.useEffect(() => {
    const saved = window.localStorage.getItem(RAIL_KEY);
    setWide(saved ? saved === 'wide' : !compactByDefault(currentPath));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const toggleWide = () =>
    setWide((w) => {
      window.localStorage.setItem(RAIL_KEY, w ? 'compact' : 'wide');
      return !w;
    });
  const current = activeHref(nav, currentPath);
  const moreButton = React.useRef<HTMLButtonElement>(null);
  const panel = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!/Mac|iPhone|iPad/.test(navigator.platform)) setShortcut('Ctrl K');
    const onKey = (e: KeyboardEvent) => {
      if (isCommandShortcut(e)) {
        e.preventDefault();
        setMore(false);
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // IATS-272: the panel opens level with its button and moves up only as far as it must to fit.
  const [panelTop, setPanelTop] = React.useState<number | null>(null);
  React.useLayoutEffect(() => {
    if (!more || !panel.current || !moreButton.current) {
      setPanelTop(null);
      return;
    }
    const gap = 12;
    const button = moreButton.current.getBoundingClientRect();
    const height = panel.current.offsetHeight;
    setPanelTop(Math.max(gap, Math.min(button.top, window.innerHeight - height - gap)));
  }, [more, wide]);

  // The More panel closes on Escape and outside clicks, and gives focus back to its button.
  React.useEffect(() => {
    if (!more) return;
    panel.current?.querySelector<HTMLElement>('a,button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setMore(false);
        moreButton.current?.focus();
      }
    };
    const onDown = (e: MouseEvent) => {
      if (
        !panel.current?.contains(e.target as Node) &&
        !moreButton.current?.contains(e.target as Node)
      )
        setMore(false);
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('mousedown', onDown);
    };
  }, [more]);

  React.useEffect(() => setMore(false), [currentPath]);

  const navigate = (href: string) => (onNavigate ? onNavigate(href) : window.location.assign(href));
  const rail = nav.filter((n) => n.section === 'rail' && !n.footer);
  const footer = nav.filter((n) => n.footer);
  const rest = nav.filter((n) => n.section !== 'rail' && !n.footer);
  // IATS-272: beside the rail the panel lists only what the rail does not; on phones it lists all.
  const panelGroups = moreSections(nav, { includeRail: false });
  const phoneGroups = moreSections(nav, { includeRail: true });
  const moreActive = rest.some((n) => n.href === current);

  const railLink = (item: NavItem) => {
    const isActive = item.href === current;
    return (
      <li key={item.href} className="group/rail relative">
        {renderLink({
          href: item.href,
          'aria-current': isActive ? 'page' : undefined,
          'aria-label': wide ? undefined : item.label,
          className: cn(
            'relative flex h-10 items-center rounded-full transition-colors duration-fast ease-standard focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            wide ? 'w-full gap-3 px-3 text-sm' : 'w-10 justify-center',
            isActive
              ? 'bg-secondary font-medium text-foreground'
              : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
          ),
          children: (
            <>
              <Icon name={item.icon} size={18} className="shrink-0" />
              {wide ? <span className="truncate">{item.label}</span> : null}
            </>
          ),
        })}
        <span
          role="presentation"
          hidden={wide}
          className="pointer-events-none absolute left-12 top-1/2 z-50 -translate-y-1/2 whitespace-nowrap rounded-sm bg-foreground px-2 py-1 text-caption text-background opacity-0 shadow-raised transition-opacity duration-fast group-focus-within/rail:opacity-100 group-hover/rail:opacity-100"
        >
          {item.label}
        </span>
      </li>
    );
  };

  // Sections flow down balanced columns and are never split, so short ones leave no holes.
  const fullList = (groups: { title: string; items: NavItem[] }[], onPick?: () => void) => (
    <div className="gap-x-4 sm:columns-2 [&>section]:mb-4 [&>section:last-child]:mb-0">
      {groups.map(({ title, items }) => (
        <section key={title} aria-label={title} className="break-inside-avoid">
          <h2 className="px-2 pb-1 text-label text-muted-foreground">{title}</h2>
          <ul role="list" className="flex flex-col">
            {items.map((item) => (
              <li key={item.href}>
                {renderLink({
                  href: item.href,
                  'aria-current': item.href === current ? 'page' : undefined,
                  onClick: onPick,
                  className: cn(
                    'flex min-h-target items-center gap-3 rounded-md px-2 text-sm transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    item.href === current
                      ? 'bg-secondary font-semibold text-foreground'
                      : 'text-foreground hover:bg-secondary',
                  ),
                  children: (
                    <>
                      <Icon name={item.icon} size={16} className="text-muted-foreground" />
                      {item.label}
                    </>
                  ),
                })}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );

  return (
    <div className="min-h-dvh bg-background text-foreground md:flex">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-card px-3 py-2 text-sm shadow-raised focus:not-sr-only focus:fixed focus:left-2 focus:top-2"
      >
        Skip to content
      </a>
      <aside
        aria-label="Primary"
        className={cn(
          'sticky top-0 z-40 hidden h-dvh shrink-0 flex-col gap-3 bg-muted py-3 text-foreground md:flex',
          wide ? 'w-52 items-stretch px-3' : 'w-16 items-center',
        )}
      >
        {renderLink({
          href: homeHref,
          'aria-label': `Insyght ${product} home`,
          className: cn(
            'flex h-10 items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            wide ? 'gap-2 px-1' : 'w-10 justify-center',
          ),
          children: (
            <>
              <BrandSymbol className="h-8 w-8 shrink-0 dark:hidden" />
              <BrandSymbol tone="dark" className="hidden h-8 w-8 shrink-0 dark:block" />
              {wide ? (
                <span className="text-heading">
                  Insyght <span className="font-normal text-muted-foreground">{product}</span>
                </span>
              ) : null}
            </>
          ),
        })}
        <div className="group/rail relative">
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-haspopup="dialog"
            aria-label={wide ? undefined : `Search or jump to (${shortcut})`}
            aria-keyshortcuts="Meta+K Control+K"
            className={cn(
              'flex h-10 items-center rounded-full text-muted-foreground transition-colors duration-fast hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              wide ? 'w-full gap-3 bg-card px-3 text-sm shadow-card' : 'w-10 justify-center',
            )}
          >
            <Icon name="search" size={18} className="shrink-0" />
            {wide ? (
              <>
                <span className="flex-1 text-left">Search</span>
                <kbd className="font-mono text-caption">{shortcut}</kbd>
              </>
            ) : null}
          </button>
          <span
            hidden={wide}
            className="pointer-events-none absolute left-12 top-1/2 z-50 -translate-y-1/2 whitespace-nowrap rounded-sm bg-foreground px-2 py-1 text-caption text-background opacity-0 shadow-raised transition-opacity duration-fast group-focus-within/rail:opacity-100 group-hover/rail:opacity-100"
          >
            Search or jump to <kbd className="ml-1 font-mono">{shortcut}</kbd>
          </span>
        </div>
        <nav
          aria-label="Main"
          className={cn(
            'flex flex-1 flex-col',
            // Short screens scroll the labelled list; compact keeps its tooltips unclipped.
            wide ? '-mx-3 min-h-0 items-stretch overflow-y-auto px-3' : 'items-center',
          )}
        >
          <ul
            className={cn('flex flex-col gap-1', wide ? 'items-stretch' : 'items-center')}
            role="list"
          >
            {rail.map(railLink)}
            <li className="group/rail relative">
              <button
                ref={moreButton}
                type="button"
                aria-expanded={more}
                aria-controls="shell-more"
                aria-label={wide ? undefined : 'More areas'}
                onClick={() => setMore((m) => !m)}
                className={cn(
                  'relative flex h-10 items-center rounded-full transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  wide ? 'w-full gap-3 px-3 text-sm' : 'w-10 justify-center',
                  more || moreActive
                    ? 'bg-secondary font-medium text-foreground'
                    : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
                )}
              >
                <Icon name="more" size={18} className="shrink-0" />
                {wide ? <span>More areas</span> : null}
              </button>
              <span
                hidden={wide}
                className="pointer-events-none absolute left-12 top-1/2 z-50 -translate-y-1/2 whitespace-nowrap rounded-sm bg-foreground px-2 py-1 text-caption text-background opacity-0 shadow-raised transition-opacity duration-fast group-focus-within/rail:opacity-100 group-hover/rail:opacity-100"
              >
                More
              </span>
            </li>
          </ul>
          <ul
            className={cn('mt-auto flex flex-col gap-1', wide ? 'items-stretch' : 'items-center')}
            role="list"
          >
            {footer.map(railLink)}
            <li className="group/rail relative">
              <button
                type="button"
                onClick={toggleWide}
                aria-pressed={wide}
                aria-label={wide ? undefined : 'Show menu labels'}
                className={cn(
                  'flex h-10 items-center rounded-full text-muted-foreground transition-colors duration-fast hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  wide ? 'w-full gap-3 px-3 text-sm' : 'w-10 justify-center',
                )}
              >
                <Icon
                  name={wide ? 'chevron-left' : 'chevron-right'}
                  size={18}
                  className="shrink-0"
                />
                {wide ? <span>Hide labels</span> : null}
              </button>
              <span
                hidden={wide}
                className="pointer-events-none absolute left-12 top-1/2 z-50 -translate-y-1/2 whitespace-nowrap rounded-sm bg-foreground px-2 py-1 text-caption text-background opacity-0 shadow-raised transition-opacity duration-fast group-focus-within/rail:opacity-100 group-hover/rail:opacity-100"
              >
                Show labels
              </span>
            </li>
          </ul>
        </nav>
        {more ? (
          <div
            id="shell-more"
            ref={panel}
            style={panelTop === null ? undefined : { top: panelTop }}
            role="region"
            aria-label="All areas"
            className={cn(
              wide ? 'left-56' : 'left-16',
              'absolute top-3 z-50 max-h-[calc(100dvh-24px)] w-[min(560px,calc(100vw-80px))] overflow-y-auto rounded-xl bg-card p-4 shadow-raised motion-safe:animate-[shell-in_170ms_cubic-bezier(0,0,0.2,1)]',
            )}
          >
            {fullList(panelGroups, () => setMore(false))}
          </div>
        ) : null}
      </aside>

      <header className="sticky top-0 z-40 flex items-center justify-between gap-2 border-b border-border/70 bg-background/95 px-3 py-2 backdrop-blur md:hidden">
        {renderLink({
          href: homeHref,
          className: 'flex min-h-target items-center gap-2 rounded-md px-1',
          children: (
            <>
              <BrandSymbol className="h-7 w-7 dark:hidden" />
              <BrandSymbol tone="dark" className="hidden h-7 w-7 dark:block" />
              <span className="text-heading">
                Insyght <span className="font-normal text-muted-foreground">{product}</span>
              </span>
            </>
          ),
        })}
        <div className="flex gap-1">
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label="Search or jump to"
            aria-haspopup="dialog"
            className="flex h-control w-control items-center justify-center rounded-md bg-card shadow-card"
          >
            <Icon name="search" />
          </button>
          <button
            type="button"
            onClick={() => setMore((m) => !m)}
            aria-expanded={more}
            aria-controls="shell-menu"
            className="flex h-control items-center gap-1 rounded-md bg-card px-3 text-sm shadow-card"
          >
            Menu
          </button>
        </div>
      </header>
      {more ? (
        <div
          id="shell-menu"
          className="fixed inset-x-0 bottom-0 top-[61px] z-40 overflow-y-auto bg-background p-4 md:hidden"
        >
          {fullList(phoneGroups, () => setMore(false))}
        </div>
      ) : null}

      <div id="main" className="min-w-0 flex-1">
        {children}
      </div>

      <CommandMenu
        commands={commands}
        open={open}
        onOpenChange={setOpen}
        onSelect={(c) => navigate(c.href)}
      />
    </div>
  );
}
