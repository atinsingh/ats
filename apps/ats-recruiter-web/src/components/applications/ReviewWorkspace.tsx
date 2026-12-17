'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Button, Icon, Input, cn } from '@jobocate/ui';

import { RecruiterAppShell } from '../RecruiterAppShell';
import type { WorkspaceData } from '../../lib/applications/load';
import {
  ALLOWED,
  NEXT_STAGE,
  SORTS,
  VIEWS,
  ago,
  applyState,
  counts,
  inView,
  isTypingTarget,
  stageLabel,
  step,
  toQuery,
  withStage,
  type QueueRow,
  type QueueState,
  type Stage,
  type ViewId,
} from '../../lib/applications/queue';
import { ApplicationDetail, prefetchDetail, type MoveState } from './ApplicationDetail';
import { ApiError, api, type Check } from './api';

type Column = 'applied' | 'progress' | 'city' | 'stage';
const COLUMN_LABELS: Record<Column, string> = { applied: 'Waiting', progress: 'Checked', city: 'Location', stage: 'Stage' };
const PREFS_KEY = 'insyght.review.prefs.v1';
const VIEWS_KEY = 'insyght.review.savedViews.v1';

type Prefs = { density: 'compact' | 'comfortable'; columns: Column[]; queueWidth: number; singleKeys: boolean };
const DEFAULT_PREFS: Prefs = { density: 'compact', columns: ['applied', 'progress'], queueWidth: 360, singleKeys: true };

function usePrefs(): [Prefs, (p: Partial<Prefs>) => void] {
  const [prefs, set] = React.useState<Prefs>(DEFAULT_PREFS);
  React.useEffect(() => {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (raw) set({ ...DEFAULT_PREFS, ...JSON.parse(raw) });
    } catch {
      /* ignore */
    }
  }, []);
  const update = React.useCallback((p: Partial<Prefs>) => {
    set((cur) => {
      const nextPrefs = { ...cur, ...p };
      try {
        localStorage.setItem(PREFS_KEY, JSON.stringify(nextPrefs));
      } catch {
        /* ignore */
      }
      return nextPrefs;
    });
  }, []);
  return [prefs, update];
}

type SavedView = { name: string; query: string };

const PRIMARY_VIEWS: ViewId[] = ['needs-review', 'screening', 'shortlisted'];

function SortHeader({ label, active, dir, onClick, className }: { label: string; active: boolean; dir: 'asc' | 'desc'; onClick: () => void; className?: string }) {
  return (
    <span className={cn('flex shrink-0', className)}>
      <button
        type="button"
        onClick={onClick}
        aria-label={`Sort by ${label}${active ? (dir === 'asc' ? ', currently ascending' : ', currently descending') : ''}`}
        className={cn('flex items-center gap-0.5 rounded-sm uppercase tracking-wide hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', active && 'text-foreground')}
      >
        {label}
        {active ? <span aria-hidden>{dir === 'asc' ? '↑' : '↓'}</span> : null}
      </button>
    </span>
  );
}

export function ReviewWorkspace({
  data,
  initial,
  me,
  nowIso,
  canMove = true,
}: {
  data: WorkspaceData;
  initial: QueueState;
  me: string;
  nowIso: string;
  /** False for hiring managers: they read and leave notes; a recruiter moves applications. */
  canMove?: boolean;
}) {
  const router = useRouter();
  const [state, setState] = React.useState<QueueState>(initial);
  const [rows, setRows] = React.useState<QueueRow[]>(data.rows);
  const [prefs, setPrefs] = usePrefs();
  const [move, setMove] = React.useState<MoveState>(null);
  // A moved row stays where it was, marked, until the reviewer moves on: the list never jumps
  // under the cursor. Its counts reconcile at once.
  const [anchored, setAnchored] = React.useState<{ id: string; index: number } | null>(null);
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [narrow, setNarrow] = React.useState(false);
  const [help, setHelp] = React.useState(false);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState<SavedView[]>([]);
  const listRef = React.useRef<HTMLDivElement>(null);
  const searchRef = React.useRef<HTMLInputElement>(null);
  const moreRef = React.useRef<HTMLDetailsElement>(null);
  const now = Date.parse(nowIso);

  React.useEffect(() => setRows(data.rows), [data.rows]);
  React.useEffect(() => {
    const mq = window.matchMedia('(max-width: 1023px)');
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  React.useEffect(() => {
    try {
      setSaved(JSON.parse(localStorage.getItem(VIEWS_KEY) ?? '[]'));
    } catch {
      /* ignore */
    }
  }, []);

  const visible = React.useMemo(() => {
    const v = applyState(rows, state);
    if (anchored && !v.some((r) => r.applicationId === anchored.id)) {
      const r = rows.find((x) => x.applicationId === anchored.id);
      if (r) v.splice(Math.min(anchored.index, v.length), 0, r);
    }
    return v;
  }, [rows, state, anchored]);
  const c = React.useMemo(() => counts(rows), [rows]);
  const current = state.app ? (visible.find((r) => r.applicationId === state.app) ?? rows.find((r) => r.applicationId === state.app) ?? null) : null;
  const index = current ? visible.findIndex((r) => r.applicationId === current.applicationId) : -1;

  // ------------------------------------------------------------ URL sync
  const writeUrl = React.useCallback(
    (s: QueueState, mode: 'push' | 'replace') => {
      const url = `/recruiter/applications${toQuery(s)}`;
      if (mode === 'push') window.history.pushState(null, '', url);
      else window.history.replaceState(null, '', url);
    },
    [],
  );
  React.useEffect(() => {
    const onPop = () => {
      const sp = Object.fromEntries(new URLSearchParams(window.location.search));
      if ((sp.job ?? null) !== (state.jobId ?? null)) {
        router.refresh();
        return;
      }
      setState((s) => ({ ...s, view: (sp.view as ViewId) ?? 'needs-review', sort: (sp.sort as QueueState['sort']) ?? 'oldest', q: sp.q ?? '', flag: (sp.flag as QueueState['flag']) ?? null, app: sp.app ?? null }));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [router, state.jobId]);

  // The URL is written outside state updaters: React may run an updater twice in development,
  // which would push two history entries for one step.
  const stateRef = React.useRef(state);
  stateRef.current = state;
  const update = (patch: Partial<QueueState>, mode: 'push' | 'replace' = 'push') => {
    const nextState = { ...stateRef.current, ...patch };
    stateRef.current = nextState;
    writeUrl(nextState, mode);
    setState(nextState);
  };

  const switchView = (id: ViewId) => {
    setAnchored(null);
    setSelected(new Set());
    // On wide screens the first person in the new view opens at once; there is room to read.
    const first = narrow ? null : (applyState(rows, { ...state, view: id })[0]?.applicationId ?? null);
    update({ view: id, app: first });
  };
  // Opening the page with nobody chosen opens the first person in the queue (wide screens only).
  const [settled, setSettled] = React.useState(false);
  React.useEffect(() => {
    setSettled(true);
    if (state.app || window.matchMedia('(max-width: 1023px)').matches) return;
    const first = visible[0]?.applicationId;
    if (first) open(first);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const open = React.useCallback(
    (id: string | null) => {
      setNotice(null);
      if (anchored && anchored.id !== id) setAnchored(null);
      if (move && move.appId !== id && move.phase !== 'pending') setMove(null);
      // Selection replaces history on wide screens (Back leaves the queue); on narrow screens opening
      // a person is a step of its own, so Back returns to the list.
      const nextState = { ...stateRef.current, app: id };
      stateRef.current = nextState;
      writeUrl(nextState, narrow && id ? 'push' : 'replace');
      setState(nextState);
    },
    [anchored, move, narrow, writeUrl],
  );

  // Keep the selected row visible and remember the scroll position for this exact queue.
  const scrollKey = `insyght.review.scroll:${state.jobId}:${state.view}:${state.sort}:${state.q}:${state.flag}`;
  React.useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const saved = sessionStorage.getItem(scrollKey);
    if (saved) el.scrollTop = Number(saved);
    const onScroll = () => sessionStorage.setItem(scrollKey, String(el.scrollTop));
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [scrollKey]);
  React.useEffect(() => {
    if (!state.app) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-row="${state.app}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [state.app]);
  // Returning to the page (Back from another screen): focus goes back to the selected row.
  React.useEffect(() => {
    const el = state.app ? listRef.current?.querySelector<HTMLElement>(`[data-row="${state.app}"] [data-row-button]`) : null;
    el?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Prefetch the next person so J feels instant.
  React.useEffect(() => {
    if (index >= 0) prefetchDetail(visible[index + 1]);
  }, [index, visible]);

  const go = React.useCallback(
    (d: 1 | -1) => {
      const anchorIndex = anchored?.index ?? index;
      const id = step(visible.filter((r) => r.applicationId !== anchored?.id || r.applicationId === state.app), state.app, d, anchorIndex);
      // If the current row is anchored (moved), step from its slot but skip it.
      if (anchored && state.app === anchored.id) {
        const rest = visible.filter((r) => r.applicationId !== anchored.id);
        const target = d === 1 ? rest[anchored.index] ?? rest[rest.length - 1] : rest[anchored.index - 1] ?? rest[0];
        if (target) open(target.applicationId);
        else setNotice(`Nobody else in ${VIEWS.find((v) => v.id === state.view)?.label}${state.q || state.flag ? ' with these filters' : ''}.`);
        return;
      }
      if (id && id !== state.app) open(id);
      else if (id) setNotice(d === 1 ? 'That is the last person in this view.' : 'That is the first person in this view.');
    },
    [anchored, index, open, state.app, state.view, state.q, state.flag, visible],
  );

  // ------------------------------------------------------------ keyboard
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (isTypingTarget(e.target as HTMLElement)) return;
      // WCAG 2.1.4: single-character shortcuts can be turned off. Arrow keys and Esc keep working.
      if (!prefs.singleKeys && e.key.length === 1) return;
      switch (e.key) {
        case 'j':
        case 'ArrowDown':
          e.preventDefault();
          go(1);
          break;
        case 'k':
        case 'ArrowUp':
          e.preventDefault();
          go(-1);
          break;
        case '/':
          e.preventDefault();
          searchRef.current?.focus();
          break;
        case 'n':
          if (current) {
            e.preventDefault();
            window.dispatchEvent(new Event('review:focus-note'));
          }
          break;
        case '?':
          e.preventDefault();
          setHelp((h) => !h);
          break;
        case 'Escape':
          if (help) setHelp(false);
          else if (narrow && state.app) window.history.back();
          else if (selected.size) setSelected(new Set());
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current, go, help, narrow, prefs.singleKeys, selected.size, state.app]);

  // ------------------------------------------------------------ moves and checks
  const onMoved = (appId: string, stage: Stage, version: number) => {
    const i = visible.findIndex((r) => r.applicationId === appId);
    setRows((rs) => withStage(rs, appId, stage, version));
    setAnchored({ id: appId, index: Math.max(0, i) });
    setSelected((s) => {
      const n = new Set(s);
      n.delete(appId);
      return n;
    });
  };
  const onChecksChanged = (appId: string, checks: Check[]) => {
    setRows((rs) =>
      rs.map((r) =>
        r.applicationId === appId
          ? { ...r, verified: checks.filter((x) => x.status === 'VERIFIED').length, clarify: checks.filter((x) => x.status === 'CLARIFY').length, notShown: checks.filter((x) => x.status === 'NOT_SHOWN').length }
          : r,
      ),
    );
  };

  // ------------------------------------------------------------ bulk
  const [bulk, setBulk] = React.useState<null | { to: Stage; phase: 'preview' | 'running' | 'done'; results: Record<string, string | 'ok'> }>(null);
  const selectedRows = visible.filter((r) => selected.has(r.applicationId));
  const runBulk = async (to: Stage, only?: string[]) => {
    const targets = selectedRows.filter((r) => ALLOWED[r.stage]?.includes(to) && (!only || only.includes(r.applicationId)));
    setBulk({ to, phase: 'running', results: {} });
    const results: Record<string, string | 'ok'> = {};
    for (const r of targets) {
      try {
        const res = await api<{ status: Stage; version: number }>('application', `/api/v1/applications/${r.applicationId}/status`, {
          method: 'POST',
          body: { to, expectedVersion: r.version },
        });
        results[r.applicationId] = 'ok';
        setRows((rs) => withStage(rs, r.applicationId, res.status, res.version));
      } catch (e) {
        results[r.applicationId] = e instanceof ApiError ? e.message : 'Failed';
      }
      setBulk({ to, phase: 'running', results: { ...results } });
    }
    setBulk({ to, phase: 'done', results });
    setSelected(new Set(Object.entries(results).filter(([, v]) => v !== 'ok').map(([k]) => k)));
  };

  const saveView = () => {
    const label = `${VIEWS.find((v) => v.id === state.view)?.label}${state.q ? ` · “${state.q}”` : ''}${state.flag ? ` · ${state.flag}` : ''}`;
    const entry = { name: label, query: toQuery({ ...state, app: null }) };
    const list = [entry, ...saved.filter((s) => s.query !== entry.query)].slice(0, 8);
    setSaved(list);
    localStorage.setItem(VIEWS_KEY, JSON.stringify(list));
  };

  // ------------------------------------------------------------ resize
  const dragging = React.useRef<{ x: number; w: number } | null>(null);
  const onDragStart = (e: React.PointerEvent) => {
    dragging.current = { x: e.clientX, w: prefs.queueWidth };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onDrag = (e: React.PointerEvent) => {
    if (!dragging.current) return;
    const w = Math.min(560, Math.max(280, dragging.current.w + e.clientX - dragging.current.x));
    setPrefs({ queueWidth: w });
  };
  const onDragKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      setPrefs({ queueWidth: Math.min(560, Math.max(280, prefs.queueWidth + (e.key === 'ArrowLeft' ? -24 : 24))) });
    }
  };

  const job = data.job;
  const view = VIEWS.find((v) => v.id === state.view)!;
  const sort = SORTS.find((s) => s.id === state.sort)!;
  const rowH = prefs.density === 'compact' ? 'h-row' : 'h-row-comfortable';
  const queueWidth = prefs.queueWidth;
  const showQueue = !narrow || !current;
  const showDetail = !narrow || !!current;
  const cols = prefs.columns;

  const queue = (
    <section aria-label="Applications queue" className="flex h-full min-h-0 flex-col">
      <div className="flex flex-col gap-2 border-b border-border/70 px-3 py-2">
        <div className="flex items-center gap-1">
          <div role="tablist" aria-label="Views" className="-mx-1 flex min-w-0 gap-0.5">
            {PRIMARY_VIEWS.map((id) => {
              const v = VIEWS.find((x) => x.id === id)!;
              return (
                <button
                  key={v.id}
                  role="tab"
                  aria-selected={state.view === v.id}
                  title={v.hint}
                  onClick={() => switchView(v.id)}
                  className={cn(
                    'flex h-control-sm shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-[13px] transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    state.view === v.id ? 'bg-card font-semibold text-foreground shadow-card' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {v.label}
                  <span className="tabular-nums text-muted-foreground">{c[v.id]}</span>
                </button>
              );
            })}
          </div>
          <details
            className="relative ml-auto shrink-0"
            ref={moreRef}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && moreRef.current?.open) {
                e.stopPropagation();
                moreRef.current.open = false;
                moreRef.current.querySelector('summary')?.focus();
              }
            }}
          >
            <summary
              aria-label={PRIMARY_VIEWS.includes(state.view) ? 'More views' : `More views, showing ${view.label}`}
              title="More views"
              className={cn(
                'flex h-control-sm w-control-sm cursor-pointer list-none items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden',
                !PRIMARY_VIEWS.includes(state.view) && 'bg-card text-foreground shadow-card',
              )}
            >
              <Icon name="more" size={16} />
            </summary>
            <div className="status-in absolute right-0 top-full z-30 mt-1 w-48 rounded-lg bg-popover p-1 shadow-raised" role="group" aria-label="More views">
              {VIEWS.filter((v) => !PRIMARY_VIEWS.includes(v.id)).map((v) => (
                <button
                  key={v.id}
                  type="button"
                  aria-current={state.view === v.id ? 'true' : undefined}
                  title={v.hint}
                  onClick={() => {
                    if (moreRef.current) moreRef.current.open = false;
                    switchView(v.id);
                  }}
                  className={cn('flex min-h-target w-full items-center justify-between rounded-md px-2 text-left text-small hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', state.view === v.id && 'font-semibold')}
                >
                  {v.label}
                  <span className="tabular-nums text-muted-foreground">{c[v.id]}</span>
                </button>
              ))}
            </div>
          </details>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="queue-search" className="sr-only">
            Filter by name or location
          </label>
          <Input
            id="queue-search"
            ref={searchRef}
            value={state.q}
            onChange={(e) => update({ q: e.target.value }, 'replace')}
            onKeyDown={(e) => {
              if (e.key === 'Escape') (e.target as HTMLInputElement).blur();
              if (e.key === 'Enter') {
                (e.target as HTMLInputElement).blur();
                if (!state.app && visible[0]) open(visible[0].applicationId);
              }
            }}
            placeholder="Filter by name or city  /"
            className="h-control-sm min-w-0 flex-1 text-[13px]"
          />
          <label htmlFor="queue-flag" className="sr-only">
            Show
          </label>
          <select
            id="queue-flag"
            value={state.flag ?? ''}
            onChange={(e) => update({ flag: (e.target.value || null) as QueueState['flag'] })}
            className={cn('h-control-sm shrink-0 rounded-md border border-input bg-card px-1.5 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', state.flag && 'border-primary font-semibold')}
          >
            <option value="">Everyone</option>
            <option value="questions">Has questions</option>
            <option value="unreadable">Resume not read</option>
          </select>
        </div>
        <p className="truncate text-caption text-muted-foreground" title={sort.explain}>
          {PRIMARY_VIEWS.includes(state.view) ? null : <span className="font-semibold text-foreground">{view.label} · </span>}
          {sort.explain}
        </p>
        {saved.length > 0 ? (
          <div className="flex flex-wrap gap-1" aria-label="Saved views">
            {saved.map((s) => (
              <a key={s.query} href={`/recruiter/applications${s.query}`} className="rounded-sm bg-muted px-1.5 py-0.5 text-caption hover:bg-selected">
                {s.name}
              </a>
            ))}
          </div>
        ) : null}
      </div>

      {selected.size > 0 ? (
        <div className="status-in flex flex-wrap items-center gap-2 border-b border-border/70 bg-selected/60 px-3 py-2 text-small" role="region" aria-label="Bulk actions">
          <span className="font-semibold tabular-nums">
            {selected.size} selected in {view.label}
          </span>
          <span className="text-muted-foreground">of {visible.length} shown</span>
          {(() => {
            const to = NEXT_STAGE[selectedRows[0]?.stage as Stage];
            return to && canMove ? (
              <Button size="sm" variant="outline" onClick={() => setBulk({ to, phase: 'preview', results: {} })}>
                Move to {stageLabel(to)}…
              </Button>
            ) : null;
          })()}
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
            Clear
          </Button>
        </div>
      ) : null}

      {bulk ? (
        <div className="status-in border-b border-border/70 bg-card px-3 py-3 text-small" role="region" aria-label="Bulk move preview">
          {(() => {
            const ok = selectedRows.filter((r) => ALLOWED[r.stage]?.includes(bulk.to));
            const blocked = selectedRows.filter((r) => !ALLOWED[r.stage]?.includes(bulk.to));
            const failed = Object.entries(bulk.results).filter(([, v]) => v !== 'ok');
            return (
              <>
                {bulk.phase === 'preview' ? (
                  <>
                    <p className="font-semibold">
                      Move {ok.length} application{ok.length === 1 ? '' : 's'} to {stageLabel(bulk.to)}?
                    </p>
                    <p className="text-muted-foreground">
                      {ok.map((r) => r.name).join(', ')}. Each candidate with a portal account gets a status update.
                      {blocked.length ? ` ${blocked.length} can’t move there from their stage and will be skipped.` : ''}
                    </p>
                    <div className="mt-2 flex gap-2">
                      <Button size="sm" onClick={() => runBulk(bulk.to)} disabled={ok.length === 0}>
                        Move {ok.length}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setBulk(null)}>
                        Cancel
                      </Button>
                    </div>
                  </>
                ) : bulk.phase === 'running' ? (
                  <p aria-live="polite">
                    Moving… {Object.keys(bulk.results).length} of {ok.length} done
                  </p>
                ) : (
                  <div aria-live="polite">
                    <p className="font-semibold">
                      {Object.values(bulk.results).filter((v) => v === 'ok').length} moved to {stageLabel(bulk.to)}.
                      {failed.length ? ` ${failed.length} did not move.` : ''}
                    </p>
                    {failed.length ? (
                      <ul className="mt-1 text-danger" role="list">
                        {failed.map(([id, msg]) => (
                          <li key={id}>
                            {rows.find((r) => r.applicationId === id)?.name}: {msg}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    <div className="mt-2 flex gap-2">
                      {failed.length ? (
                        <Button size="sm" variant="outline" onClick={() => runBulk(bulk.to, failed.map(([id]) => id))}>
                          Retry {failed.length}
                        </Button>
                      ) : null}
                      <Button size="sm" variant="ghost" onClick={() => setBulk(null)}>
                        Done
                      </Button>
                    </div>
                  </div>
                )}
              </>
            );
          })()}
        </div>
      ) : null}

      <div className="flex h-8 items-center gap-2 border-b border-border/70 px-3 text-label uppercase tracking-wide text-muted-foreground">
        <span className="w-4 shrink-0" aria-hidden />
        <SortHeader label="Name" active={state.sort === 'name'} dir="asc" onClick={() => update({ sort: 'name' })} className="flex-1 justify-start" />
        {(cols.length ? cols : (['applied'] as Column[])).map((col) =>
          col === 'applied' ? (
            <SortHeader
              key={col}
              label={COLUMN_LABELS.applied}
              active={state.sort === 'oldest' || state.sort === 'newest'}
              dir={state.sort === 'newest' ? 'desc' : 'asc'}
              onClick={() => update({ sort: state.sort === 'oldest' ? 'newest' : 'oldest' })}
              className="w-14 justify-end"
            />
          ) : (
            <span key={col} aria-hidden className={cn('shrink-0 truncate', col === 'progress' ? 'w-20 text-right' : 'w-24')}>
              {COLUMN_LABELS[col]}
            </span>
          ),
        )}
      </div>

      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto" data-testid="queue-list">
        {visible.length === 0 ? (
          <div className="p-6 text-center">
            <p className="text-subheading">{rows.length === 0 ? 'No applications for this job yet' : state.q || state.flag ? 'Nobody matches these filters' : `Nobody in ${view.label}`}</p>
            <p className="mt-1 text-small text-muted-foreground">
              {rows.length === 0
                ? 'Share the job’s apply link, or add people from Candidates.'
                : state.q || state.flag
                  ? 'Clear the filter to see everyone in this view.'
                  : view.id === 'needs-review'
                    ? 'Everyone who applied has been looked at. Nice.'
                    : 'Try another view.'}
            </p>
            {state.q || state.flag ? (
              <Button className="mt-3" size="sm" variant="outline" onClick={() => update({ q: '', flag: null })}>
                Clear filters
              </Button>
            ) : null}
          </div>
        ) : (
          <ul aria-label={`${view.label}, ${visible.length} people`}>
            {visible.map((r) => {
              const isSel = r.applicationId === state.app;
              const isAnchored = anchored?.id === r.applicationId && !inView(r, state.view);
              const pendingHere = move?.appId === r.applicationId && move.phase === 'pending';
              const total = data.requirements.length;
              const decided = r.verified + r.clarify + r.notShown;
              return (
                <li
                  key={r.applicationId}
                  id={`row-${r.applicationId}`}
                  data-row={r.applicationId}
                  className={cn('group relative flex items-center gap-2 px-3', rowH, isSel ? 'bg-selected' : 'hover:bg-muted', isAnchored && 'opacity-70')}
                >
                  {isSel ? <span aria-hidden className="absolute inset-y-1 left-0 w-[3px] rounded-r bg-accent-ink" /> : null}
                  <input
                    type="checkbox"
                    aria-label={`Select ${r.name}`}
                    checked={selected.has(r.applicationId)}
                    onChange={(e) =>
                      setSelected((s) => {
                        const n = new Set(s);
                        if (e.target.checked) n.add(r.applicationId);
                        else n.delete(r.applicationId);
                        return n;
                      })
                    }
                    className="h-4 w-4 shrink-0 accent-[rgb(var(--primary))]"
                  />
                  <button
                    type="button"
                    data-row-button
                    aria-current={isSel ? 'true' : undefined}
                    onClick={() => open(r.applicationId)}
                    className="flex h-full min-w-0 flex-1 items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <span className="min-w-0 flex-1">
                      <span className={cn('block truncate text-sm', isSel ? 'font-semibold' : 'font-medium')}>{r.name}</span>
                      {prefs.density === 'comfortable' ? (
                        <span className="block truncate text-caption text-muted-foreground">{r.city ?? '—'}</span>
                      ) : null}
                    </span>
                    {isAnchored ? (
                      <span className="status-in shrink-0 text-caption text-success">→ {stageLabel(r.stage)}</span>
                    ) : pendingHere ? (
                      <span className="shrink-0 text-caption text-muted-foreground">Moving…</span>
                    ) : null}
                    {r.parserStatus && r.parserStatus !== 'PARSED' ? (
                      <span className="shrink-0 text-muted-foreground" title="Resume not read">
                        <Icon name="file-x" size={14} />
                        <span className="sr-only">Resume not read</span>
                      </span>
                    ) : null}
                    {r.otherApplications > 0 ? (
                      <span className="shrink-0 rounded-sm bg-muted px-1 text-caption text-muted-foreground" title="Also applied to another job">
                        +{r.otherApplications}
                      </span>
                    ) : null}
                    {cols.map((col) =>
                      col === 'applied' ? (
                        <span key={col} className="w-14 shrink-0 text-right text-small tabular-nums text-muted-foreground">
                          {ago(r.appliedAt, now)}
                        </span>
                      ) : col === 'progress' ? (
                        <span key={col} className="w-20 shrink-0 text-right text-small tabular-nums text-muted-foreground" title={`${decided} of ${total} requirements reviewed, ${r.clarify} to ask`}>
                          {decided}/{total}
                          {r.clarify ? <span className="ml-1 text-warning">?{r.clarify}</span> : null}
                        </span>
                      ) : col === 'city' ? (
                        <span key={col} className="w-24 shrink-0 truncate text-small text-muted-foreground">
                          {r.city ?? '—'}
                        </span>
                      ) : (
                        <span key={col} className="w-24 shrink-0 truncate text-small text-muted-foreground">
                          {stageLabel(r.stage)}
                        </span>
                      ),
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <div className="flex items-center gap-1 whitespace-nowrap border-t border-border/70 px-2 py-1 text-caption text-muted-foreground">
        <button type="button" onClick={() => setPrefs({ density: prefs.density === 'compact' ? 'comfortable' : 'compact' })} className="rounded-sm px-1 py-1 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {prefs.density === 'compact' ? 'Roomier rows' : 'Compact rows'}
        </button>
        <>
          <details className="relative">
            <summary className="cursor-pointer list-none rounded-sm px-1 py-1 hover:text-foreground">Columns</summary>
            <div className="absolute bottom-full left-0 z-20 mb-1 w-44 rounded-lg bg-popover p-2 shadow-raised">
              {(Object.keys(COLUMN_LABELS) as Column[]).map((col) => (
                <label key={col} className="flex min-h-target items-center gap-2 text-small text-foreground">
                  <input
                    type="checkbox"
                    checked={prefs.columns.includes(col)}
                    onChange={(e) => setPrefs({ columns: e.target.checked ? [...prefs.columns, col] : prefs.columns.filter((x) => x !== col) })}
                    className="h-4 w-4"
                  />
                  {COLUMN_LABELS[col]}
                </label>
              ))}
            </div>
          </details>
        </>
        <button type="button" onClick={saveView} className="rounded-sm px-1 py-1 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          Save view
        </button>
        <a href={`/recruiter/applications/export${toQuery({ ...state, app: null })}`} className="rounded-sm px-1 py-1 hover:text-foreground">
          Export
        </a>
        <button type="button" onClick={() => setHelp(true)} className="ml-auto flex items-center gap-1 rounded-sm px-1 py-1 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Icon name="keyboard" size={14} /> <span className="sr-only">Keyboard shortcuts</span><kbd className="font-mono">?</kbd>
        </button>
      </div>
    </section>
  );

  return (
    <RecruiterAppShell>
      <div className="flex h-dvh min-h-0 flex-col max-md:h-[calc(100dvh-61px)]">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border/70 px-4 py-2.5">
          <h1 className="text-title">Applications</h1>
          <label htmlFor="job-picker" className="sr-only">
            Job
          </label>
          <select
            id="job-picker"
            value={job?.id ?? ''}
            onChange={(e) => {
              window.location.assign(`/recruiter/applications?job=${encodeURIComponent(e.target.value)}`);
            }}
            className="h-control-sm max-w-[22rem] rounded-md border border-input bg-card px-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {data.jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.title}
                {j.status !== 'PUBLISHED' ? ` (${j.status.toLowerCase()})` : ''}
              </option>
            ))}
          </select>
          {data.problems.length ? (
            <p className="text-small text-warning" role="status">
              <Icon name="alert" size={14} className="mr-1 inline" />
              {data.problems.join(' ')}
            </p>
          ) : null}
          <p role="status" aria-live="polite" className="text-small font-medium text-foreground">
            {notice}
          </p>
          <span className="ml-auto text-caption text-muted-foreground">Nothing here ranks, rejects or contacts anyone on its own.</span>
        </header>

        {!job ? (
          <div className="p-8 text-center">
            <p className="text-subheading">{data.jobs.length ? 'That job is not available' : 'No jobs yet'}</p>
            <p className="mt-1 text-small text-muted-foreground">{data.jobs.length ? 'It may be archived or belong to another firm. Pick a job above.' : 'Create a job to start receiving applications.'}</p>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1">
            {showQueue ? (
              <div style={narrow ? undefined : { width: queueWidth }} className={cn('min-h-0 shrink-0 border-r border-border/70', narrow && 'w-full border-r-0')}>
                {queue}
              </div>
            ) : null}
            {!narrow ? (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize queue"
                aria-valuenow={queueWidth}
                aria-valuemin={200}
                aria-valuemax={560}
                tabIndex={0}
                onPointerDown={onDragStart}
                onPointerMove={onDrag}
                onPointerUp={() => (dragging.current = null)}
                onKeyDown={onDragKey}
                className="w-1.5 shrink-0 cursor-col-resize bg-transparent transition-colors duration-fast hover:bg-border focus-visible:bg-ring focus-visible:outline-none"
              />
            ) : null}
            {showDetail ? (
              <div className="min-h-0 min-w-0 flex-1 bg-background">
                {current ? (
                  <ApplicationDetail
                    key={current.applicationId}
                    row={current}
                    jobTitle={job.title}
                    requirements={data.requirements}
                    requirementsDerived={data.requirementsDerived}
                    others={data.others[current.candidateId] ?? []}
                    position={{ index: Math.max(0, index), total: visible.length }}
                    singleKeys={prefs.singleKeys}
                    onStep={go}
                    onMoved={onMoved}
                    onChecksChanged={onChecksChanged}
                    move={move}
                    setMove={setMove}
                    nowIso={nowIso}
                    me={me}
                    canMove={canMove}
                    onBack={narrow ? () => window.history.back() : undefined}
                  />
                ) : !settled ? null : (
                  <div className="flex h-full items-center justify-center p-8 text-center">
                    <div>
                      <p className="text-subheading">Pick someone from the queue</p>
                      <p className="mt-1 text-small text-muted-foreground">
                        J and K move through the list. Their resume, the job’s requirements and your notes open here.
                      </p>
                      {visible[0] ? (
                        <Button className="mt-3" onClick={() => open(visible[0].applicationId)}>
                          Start with {visible[0].name}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        )}
      </div>

      {help ? (
        <div role="dialog" aria-modal="true" aria-labelledby="help-title" className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/30 p-4" onClick={() => setHelp(false)}>
          <div className="status-in w-full max-w-sm rounded-xl bg-card p-5 shadow-raised" onClick={(e) => e.stopPropagation()}>
            <h2 id="help-title" className="text-heading">
              Keyboard shortcuts
            </h2>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-small">
              {[
                ['J  ↓', 'Next person'],
                ['K  ↑', 'Previous person'],
                ['/', 'Filter the queue'],
                ['N', 'Write a note'],
                ['Ctrl Enter', 'Save the note'],
                ['Esc', 'Close, clear selection, or back to the queue'],
                ['⌘K  Ctrl K', 'Search or jump anywhere'],
                ['?', 'This list'],
              ].map(([k, d]) => (
                <React.Fragment key={k}>
                  <dt>
                    <kbd className="rounded-sm border border-border px-1.5 font-mono text-caption">{k}</kbd>
                  </dt>
                  <dd>{d}</dd>
                </React.Fragment>
              ))}
            </dl>
            <p className="mt-3 text-caption text-muted-foreground">Shortcuts never fire while you are typing. Stage moves have no shortcut, on purpose.</p>
            <label className="mt-3 flex min-h-target items-center gap-2 text-small">
              <input
                type="checkbox"
                checked={prefs.singleKeys}
                onChange={(e) => setPrefs({ singleKeys: e.target.checked })}
                className="h-4 w-4 accent-[rgb(var(--primary))]"
              />
              Single-letter shortcuts (J, K, N, /, ?)
            </label>
            <p className="text-caption text-muted-foreground">Turn these off if you use speech input or they get in your way. Arrow keys and Esc still work.</p>
            <Button className="mt-4" variant="outline" onClick={() => setHelp(false)} autoFocus>
              Close
            </Button>
          </div>
        </div>
      ) : null}
    </RecruiterAppShell>
  );
}
