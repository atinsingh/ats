'use client';

import * as React from 'react';
import Link from 'next/link';
import { Button, Icon, Textarea, cn } from '@jobocate/ui';

import {
  findEvidence,
  instructionLikeLines,
  statusLabel,
  type Finding,
  type Passage,
  type Requirement,
} from '../../lib/applications/evidence';
import { ALLOWED, NEXT_STAGE, ago, stageLabel, type QueueRow, type Stage } from '../../lib/applications/queue';
import { ApiError, api, type Check, type Note, type ResumeText, type TimelineEntry } from './api';

type Loaded = { appId: string; resume: ResumeText | null; resumeError: string | null; notes: Note[]; checks: Check[]; timeline: TimelineEntry[] };

/** Per-application cache, so stepping back and forth is instant and never mixes people. */
const cache = new Map<string, Loaded>();

async function loadAll(row: QueueRow, signal: AbortSignal): Promise<Loaded> {
  const resumeP = api<ResumeText>('candidate', `/api/v1/candidates/${row.candidateId}/resume${row.resumeId ? `?resumeId=${row.resumeId}` : ''}`, { signal })
    .then((r) => ({ r, e: null as string | null }))
    .catch((e) => {
      if ((e as Error).name === 'AbortError') throw e;
      return { r: null, e: e instanceof ApiError ? e.message : 'The resume could not be loaded.' };
    });
  const [res, notes, checks, timeline] = await Promise.all([
    resumeP,
    api<Note[]>('application', `/api/v1/applications/${row.applicationId}/notes`, { signal }),
    api<Check[]>('application', `/api/v1/applications/${row.applicationId}/requirement-checks`, { signal }),
    api<TimelineEntry[]>('application', `/api/v1/applications/${row.applicationId}/timeline?limit=50`, { signal }),
  ]);
  return { appId: row.applicationId, resume: res.r, resumeError: res.e, notes, checks, timeline };
}

export function prefetchDetail(row: QueueRow | undefined) {
  if (!row || cache.has(row.applicationId)) return;
  const c = new AbortController();
  loadAll(row, c.signal).then((d) => cache.set(row.applicationId, d)).catch(() => undefined);
}

export type MoveState = { appId: string; to: Stage; phase: 'pending' | 'done' | 'failed' | 'conflict'; message?: string } | null;

export function ApplicationDetail({
  row,
  jobTitle,
  requirements,
  requirementsDerived,
  others,
  position,
  singleKeys = true,
  onStep,
  onMoved,
  onChecksChanged,
  move,
  setMove,
  nowIso,
  me,
  canMove = true,
  onBack,
}: {
  row: QueueRow;
  jobTitle: string;
  requirements: Requirement[];
  requirementsDerived: boolean;
  others: Array<{ applicationId: string; jobId: string; jobTitle: string; stage: string }>;
  position: { index: number; total: number };
  singleKeys?: boolean;
  onStep: (d: 1 | -1) => void;
  onMoved: (appId: string, stage: Stage, version: number) => void;
  onChecksChanged: (appId: string, checks: Check[]) => void;
  move: MoveState;
  setMove: (m: MoveState) => void;
  nowIso: string;
  me: string;
  canMove?: boolean;
  onBack?: () => void;
}) {
  const [data, setData] = React.useState<Loaded | null>(() => cache.get(row.applicationId) ?? null);
  const [error, setError] = React.useState<string | null>(null);
  const [reload, setReload] = React.useState(0);

  React.useEffect(() => {
    const hit = cache.get(row.applicationId);
    setData(hit ?? null);
    setError(null);
    const c = new AbortController();
    loadAll(row, c.signal)
      .then((d) => {
        cache.set(row.applicationId, d);
        setData(d);
      })
      .catch((e) => {
        if ((e as Error).name === 'AbortError') return;
        setError(e instanceof ApiError ? e.message : 'This application could not be loaded.');
      });
    return () => c.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row.applicationId, reload]);

  // Never show the previous person's evidence under this name.
  const current = data && data.appId === row.applicationId ? data : null;
  const now = Date.parse(nowIso);
  const nowYear = new Date(nowIso).getUTCFullYear();

  const findings = React.useMemo<Finding[]>(
    () => (current ? requirements.map((r) => findEvidence(current.resume?.text, current.resume?.parserStatus ?? (current.resumeError ? 'FAILED' : null), r, nowYear)) : []),
    [current, requirements, nowYear],
  );
  const injected = React.useMemo(() => (current?.resume?.text ? instructionLikeLines(current.resume.text) : []), [current]);

  // ------------------------------------------------------------ citations
  const resumeRef = React.useRef<HTMLDivElement>(null);
  const [active, setActive] = React.useState<{ passage: Passage; label: string } | null>(null);
  const [returnTo, setReturnTo] = React.useState<number | null>(null);
  const [flashKey, setFlashKey] = React.useState(0);
  const [announce, setAnnounce] = React.useState('');
  React.useEffect(() => {
    setActive(null);
    setReturnTo(null);
    resumeRef.current?.scrollTo({ top: 0 });
  }, [row.applicationId]);

  const cite = (p: Passage, label: string) => {
    const box = resumeRef.current;
    if (!box) return;
    if (returnTo === null) setReturnTo(box.scrollTop);
    setActive({ passage: p, label });
    setFlashKey((k) => k + 1);
    setAnnounce(`Showing the resume passage for ${label}.`);
    requestAnimationFrame(() => {
      const el = box.querySelector<HTMLElement>('[data-active-cite="true"]');
      if (!el) return;
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const top = el.offsetTop - box.clientHeight / 3;
      box.scrollTo({ top: Math.max(0, top), behavior: reduce ? 'auto' : 'smooth' });
      el.focus({ preventScroll: true });
    });
  };
  const backToReading = () => {
    const box = resumeRef.current;
    if (box && returnTo !== null) box.scrollTo({ top: returnTo, behavior: 'auto' });
    setReturnTo(null);
    setActive(null);
  };

  // ------------------------------------------------------------ selection → evidence
  const [selection, setSelection] = React.useState<Passage | null>(null);
  const onResumeMouseUp = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !current?.resume?.text) return setSelection(null);
    const off = (node: Node | null, o: number) => {
      const el = node?.nodeType === 3 ? node.parentElement : (node as HTMLElement | null);
      const start = el?.closest<HTMLElement>('[data-start]');
      return start ? Number(start.dataset.start) + (node?.nodeType === 3 ? o : 0) : null;
    };
    const a = off(sel.anchorNode, sel.anchorOffset);
    const b = off(sel.focusNode, sel.focusOffset);
    if (a === null || b === null) return setSelection(null);
    const start = Math.min(a, b);
    const end = Math.max(a, b);
    const quote = current.resume.text.slice(start, end).trim();
    if (quote.length < 3) return setSelection(null);
    setSelection({ start, end, quote: quote.slice(0, 2000) });
  };

  // ------------------------------------------------------------ checks
  const checks = current?.checks ?? [];
  const checkFor = (key: string) => checks.find((c) => c.requirementKey === key);
  const [saving, setSaving] = React.useState<Record<string, 'saving' | 'error' | undefined>>({});
  const [saveError, setSaveError] = React.useState<Record<string, string>>({});
  const saveCheck = async (req: Requirement, body: Partial<Check> & { status: Check['status'] }) => {
    if (!current) return;
    const existing = checkFor(req.key);
    setSaving((s) => ({ ...s, [req.key]: 'saving' }));
    setSaveError((s) => ({ ...s, [req.key]: '' }));
    try {
      const saved = await api<Check>('application', `/api/v1/applications/${row.applicationId}/requirement-checks/${req.key}`, {
        method: 'PUT',
        body: {
          requirementText: req.text,
          status: body.status,
          resumeId: body.evidenceQuote ? current.resume?.resumeId ?? null : null,
          evidenceQuote: body.evidenceQuote ?? null,
          evidenceStart: body.evidenceStart ?? null,
          evidenceEnd: body.evidenceEnd ?? null,
          questionText: body.questionText ?? null,
          expectedVersion: existing ? existing.version : -1,
        },
      });
      const next = [...checks.filter((c) => c.requirementKey !== req.key), saved];
      const updated = { ...current, checks: next };
      cache.set(row.applicationId, updated);
      setData(updated);
      onChecksChanged(row.applicationId, next);
      setSaving((s) => ({ ...s, [req.key]: undefined }));
      setAnnounce(`Saved: ${req.text}.`);
    } catch (e) {
      setSaving((s) => ({ ...s, [req.key]: 'error' }));
      setSaveError((s) => ({ ...s, [req.key]: e instanceof ApiError ? e.message : 'Not saved. Try again.' }));
      if (e instanceof ApiError && e.status === 409) setReload((r) => r + 1);
    }
  };

  // ------------------------------------------------------------ stage moves
  const next = NEXT_STAGE[row.stage];
  const allowed = ALLOWED[row.stage] ?? [];
  const [confirmReject, setConfirmReject] = React.useState(false);
  const [reason, setReason] = React.useState('');
  const [moveMenu, setMoveMenu] = React.useState(false);
  const moving = React.useRef(false);
  const doMove = async (to: Stage, rejectionReason?: string) => {
    // One move at a time, even if two clicks land before React re-renders the disabled button.
    if (moving.current) return;
    moving.current = true;
    setMove({ appId: row.applicationId, to, phase: 'pending' });
    setMoveMenu(false);
    try {
      const res = await api<{ status: Stage; version: number }>('application', `/api/v1/applications/${row.applicationId}/status`, {
        method: 'POST',
        body: { to, rejectionReason, expectedVersion: row.version },
      });
      setMove({ appId: row.applicationId, to, phase: 'done' });
      onMoved(row.applicationId, res.status, res.version);
      setConfirmReject(false);
      setReason('');
      setReload((r) => r + 1);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        // Someone else changed it first. Show the real stage instead of retrying over their change.
        try {
          const cur = await api<{ status: Stage; version: number }>('application', `/api/v1/applications/${row.applicationId}`);
          onMoved(row.applicationId, cur.status, cur.version);
          setMove({ appId: row.applicationId, to, phase: 'conflict', message: `Someone else changed this application first. It is now in ${stageLabel(cur.status)}. Nothing was moved by you.` });
        } catch {
          setMove({ appId: row.applicationId, to, phase: 'conflict', message: e.message });
        }
        setReload((r) => r + 1);
        return;
      }
      setMove({ appId: row.applicationId, to, phase: 'failed', message: e instanceof ApiError ? e.message : 'The move did not save.' });
    } finally {
      moving.current = false;
    }
  };
  const myMove = move && move.appId === row.applicationId ? move : null;

  // ------------------------------------------------------------ notes
  const [noteText, setNoteText] = React.useState('');
  const [notePrivate, setNotePrivate] = React.useState(false);
  const [noteState, setNoteState] = React.useState<'idle' | 'saving' | 'error'>('idle');
  const [noteError, setNoteError] = React.useState('');
  const noteRef = React.useRef<HTMLTextAreaElement>(null);
  React.useEffect(() => {
    setNoteText('');
    setNoteState('idle');
  }, [row.applicationId]);
  const [openSections, setOpenSections] = useOpenSections();
  const focusPending = React.useRef(false);
  React.useEffect(() => {
    if (openSections.notes && focusPending.current) {
      focusPending.current = false;
      noteRef.current?.focus();
    }
  }, [openSections.notes]);
  React.useEffect(() => {
    const focusNote = () => {
      if (noteRef.current) return noteRef.current.focus();
      // Notes is collapsed: open it, and focus the textarea once it has mounted.
      focusPending.current = true;
      setOpenSections({ notes: true });
    };
    window.addEventListener('review:focus-note', focusNote);
    return () => window.removeEventListener('review:focus-note', focusNote);
  }, [setOpenSections]);
  const saveNote = async () => {
    if (!current || !noteText.trim()) return;
    setNoteState('saving');
    try {
      const n = await api<Note>('application', `/api/v1/applications/${row.applicationId}/notes`, {
        method: 'POST',
        body: { body: noteText, visibility: notePrivate ? 'PRIVATE' : 'TEAM' },
      });
      const updated = { ...current, notes: [n, ...current.notes] };
      cache.set(row.applicationId, updated);
      setData(updated);
      setNoteText('');
      setNoteState('idle');
      setAnnounce('Note saved.');
    } catch (e) {
      setNoteState('error');
      setNoteError(e instanceof ApiError ? e.message : 'The note did not save. Your text is still here.');
    }
  };

  const questions = checks.filter((c) => c.status === 'CLARIFY' && c.questionText);
  const decided = checks.filter((c) => c.status !== 'OPEN').length;
  const justMoved = myMove?.phase === 'done' && myMove.to === row.stage;

  const header = (
    <div className="border-b border-border/70 px-4 py-3 sm:px-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {onBack ? (
            <button type="button" onClick={onBack} className="mb-1 inline-flex min-h-target items-center gap-1 rounded-md pr-2 text-small text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <Icon name="arrow-left" size={14} /> Back to queue
            </button>
          ) : null}
          <h2 className="truncate text-title" id="detail-name">
            {row.name}
          </h2>
          <p className="text-small text-muted-foreground">
            <span className="font-semibold text-foreground">{stageLabel(row.stage)}</span>
            {' · '}
            {jobTitle}
            {row.city ? ` · ${row.city}` : ''}
            {' · applied '}
            <time dateTime={row.appliedAt} title={new Date(row.appliedAt).toLocaleString()}>
              {ago(row.appliedAt, now)} ago
            </time>
          </p>
          {others.length > 0 ? (
            <p className="mt-1 text-small text-muted-foreground">
              Also applied to{' '}
              {others.map((o, i) => (
                <React.Fragment key={o.applicationId}>
                  {i > 0 ? ', ' : ''}
                  <Link className="font-medium text-foreground underline underline-offset-2" href={`/recruiter/applications?job=${o.jobId}&view=active&app=${o.applicationId}`}>
                    {o.jobTitle}
                  </Link>{' '}
                  ({stageLabel(o.stage).toLowerCase()})
                </React.Fragment>
              ))}
              . Each application keeps its own stage and notes.
            </p>
          ) : null}
        </div>
        <div className="flex items-center gap-1">
          <span className="mr-1 text-small tabular-nums text-muted-foreground" aria-live="off">
            {justMoved ? `${Math.max(0, position.total - 1)} left in this view` : `${position.index + 1} of ${position.total}`}
          </span>
          <Button variant="outline" size="sm" className="w-control-sm px-0" aria-label="Previous person (K)" title="Previous (K)" onClick={() => onStep(-1)} disabled={position.index <= 0}>
            <Icon name="chevron-up" />
          </Button>
          <Button variant="outline" size="sm" className="w-control-sm px-0" aria-label="Next person (J)" title="Next (J)" onClick={() => onStep(1)} disabled={position.index >= position.total - 1}>
            <Icon name="chevron-down" />
          </Button>
        </div>
      </div>

      {/* Action bar: the one decision this screen exists for, always in the same place. */}
      {!canMove ? (
        <p className="mt-3 rounded-lg bg-muted px-3 py-2 text-small text-muted-foreground" data-testid="read-only-moves">
          You can read, verify evidence and leave notes. A recruiter on this job moves applications between stages.
        </p>
      ) : null}
      <div className={cn('mt-3 flex flex-wrap items-center gap-2', !canMove && 'hidden')}>
        {justMoved ? (
          // After a move the main button is the way on, not another move in the same spot, so a
          // double click or a repeated Enter cannot move someone twice (outside review, 2026-12-17).
          <Button onClick={() => onStep(1)} data-testid="next-after-move">
            Next person {singleKeys ? <kbd className="ml-1 rounded border border-current/30 px-1 font-mono text-caption">J</kbd> : null}
          </Button>
        ) : null}
        {next && allowed.includes(next) ? (
          <Button
            variant={justMoved ? 'outline' : 'default'}
            onClick={() => doMove(next)}
            disabled={myMove?.phase === 'pending'}
            aria-describedby="move-effect"
            data-testid="advance"
          >
            {myMove?.phase === 'pending' && myMove.to === next ? `Moving to ${stageLabel(next)}…` : `Move to ${stageLabel(next)}`}
          </Button>
        ) : null}
        {allowed.filter((s) => s !== next && s !== 'REJECTED').length > 0 ? (
          <div className="relative">
            <Button variant="outline" aria-expanded={moveMenu} aria-haspopup="true" onClick={() => setMoveMenu((m) => !m)} disabled={myMove?.phase === 'pending'}>
              Other stage <Icon name="chevron-down" size={14} />
            </Button>
            {moveMenu ? (
              <div role="group" aria-label="Move to another stage" className="absolute left-0 top-full z-30 mt-1 min-w-48 rounded-lg bg-popover p-1 shadow-raised status-in">
                {allowed
                  .filter((s) => s !== next && s !== 'REJECTED')
                  .map((s) => (
                    <button key={s} type="button" onClick={() => doMove(s)} className="flex min-h-target w-full items-center rounded-md px-3 text-left text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      Move to {stageLabel(s)}
                    </button>
                  ))}
              </div>
            ) : null}
          </div>
        ) : null}
        {allowed.includes('REJECTED') ? (
          <Button variant="ghost" className="text-danger" onClick={() => setConfirmReject((v) => !v)} aria-expanded={confirmReject} disabled={myMove?.phase === 'pending'}>
            Reject…
          </Button>
        ) : null}
        <span id="move-effect" className="text-caption text-muted-foreground">
          Changes this application only. The candidate gets a status update if they have a portal account.
        </span>
      </div>
      <div aria-live="polite" className="min-h-0">
        {myMove?.phase === 'done' ? (
          <p className="status-in mt-2 flex items-center gap-1 text-small text-success">
            <Icon name="check" size={14} /> Moved to {stageLabel(myMove.to)}. {singleKeys ? 'Press J for the next person.' : 'Next person is the button above.'}
          </p>
        ) : null}
        {myMove?.phase === 'conflict' ? (
          <p className="status-in mt-2 flex items-center gap-1 text-small text-warning" role="alert">
            <Icon name="alert" size={14} /> {myMove.message}
          </p>
        ) : null}
        {myMove?.phase === 'failed' ? (
          <p className="status-in mt-2 flex flex-wrap items-center gap-2 text-small text-danger" role="alert">
            <Icon name="alert" size={14} /> Not moved: {myMove.message}
            <Button size="sm" variant="outline" onClick={() => doMove(myMove.to)}>
              Try again
            </Button>
          </p>
        ) : null}
      </div>
      {confirmReject ? (
        <div className="status-in mt-3 rounded-lg border border-danger/40 bg-danger-soft p-3" role="group" aria-labelledby="reject-title">
          <p id="reject-title" className="text-subheading">
            Reject {row.name}&apos;s application to {jobTitle}?
          </p>
          <p className="text-small text-muted-foreground">
            This closes this application only. It cannot be reopened here. The candidate gets a status update if they have a portal account.
          </p>
          <label className="mt-2 block text-label" htmlFor="reject-reason">
            Reason (kept on the record, not sent to the candidate)
          </label>
          <Textarea id="reject-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} className="mt-1" />
          <div className="mt-2 flex gap-2">
            <Button variant="destructive" onClick={() => doMove('REJECTED', reason.trim() || undefined)} disabled={myMove?.phase === 'pending'}>
              Reject application
            </Button>
            <Button variant="ghost" onClick={() => setConfirmReject(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );

  if (error) {
    return (
      <section aria-labelledby="detail-name" className="flex h-full flex-col">
        {header}
        <div className="p-5" role="alert">
          <p className="text-subheading">This application could not be loaded.</p>
          <p className="text-small text-muted-foreground">{error}</p>
          <Button className="mt-3" variant="outline" onClick={() => setReload((r) => r + 1)}>
            Try again
          </Button>
        </div>
      </section>
    );
  }

  const requirementsPanel = (
    <div className="flex flex-col">
      <div className="flex items-baseline justify-between px-4 pb-2 pt-4 sm:px-5">
        <h3 className="text-subheading">Requirements</h3>
        <span className="text-caption tabular-nums text-muted-foreground">
          {decided} of {requirements.length} reviewed
          {questions.length > 0 ? ` · ${questions.length} to ask` : ''}
        </span>
      </div>
      <p className="px-4 pb-3 text-caption text-muted-foreground sm:px-5">
        The evidence finder points to resume lines; it does not judge. You decide each requirement.
        {requirementsDerived ? ' These come from the job’s skills; edit the job to write real requirements.' : ''}
      </p>
      {requirements.length === 0 ? (
        <p className="px-5 pb-4 text-small text-muted-foreground">This job has no requirements or skills yet, so there is nothing to check against.</p>
      ) : (
        <ol className="flex flex-col" role="list">
          {requirements.map((req, i) => (
            <RequirementItem
              key={`${row.applicationId}:${req.key}`}
              req={req}
              finding={current ? findings[i] : null}
              check={checkFor(req.key)}
              saving={saving[req.key]}
              error={saveError[req.key]}
              selection={selection}
              activeQuote={active?.passage ?? null}
              onCite={(p) => cite(p, req.text)}
              onSave={(b) => saveCheck(req, b)}
            />
          ))}
        </ol>
      )}
    </div>
  );

  const notesPanel = (
    <div className="border-t border-border/70 px-4 py-4 sm:px-5">
      {questions.length > 0 ? (
        <div className="mb-4">
          <SectionToggle
            id="questions-body"
            open={openSections.questions}
            onToggle={() => setOpenSections({ questions: !openSections.questions })}
          >
            Questions to clarify ({questions.length})
          </SectionToggle>
          {openSections.questions ? (
          <div id="questions-body">
          <ul className="mt-2 flex flex-col gap-1.5" role="list">
            {questions.map((q) => (
              <li key={q.id} className="text-small">
                {q.questionText}
                <span className="block text-caption text-muted-foreground">{q.requirementText}</span>
              </li>
            ))}
          </ul>
          <Button
            size="sm"
            variant="outline"
            className="mt-2"
            onClick={() => navigator.clipboard?.writeText(questions.map((q) => `- ${q.questionText}`).join('\n'))}
          >
            Copy questions
          </Button>
          </div>
          ) : null}
        </div>
      ) : null}
      <SectionToggle
        id="notes-body"
        open={openSections.notes}
        onToggle={() => setOpenSections({ notes: !openSections.notes })}
      >
        Notes ({current?.notes.length ?? 0})
      </SectionToggle>
      {openSections.notes ? (
      <div id="notes-body">
      <label htmlFor="note-input" className="sr-only">
        New note
      </label>
      <Textarea
        id="note-input"
        ref={noteRef}
        value={noteText}
        onChange={(e) => setNoteText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            saveNote();
          }
          if (e.key === 'Escape') (e.target as HTMLTextAreaElement).blur();
        }}
        placeholder="What should the next person know? (N to jump here, Ctrl+Enter to save)"
        rows={3}
        maxLength={10000}
        className="mt-2"
      />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Button size="sm" onClick={saveNote} disabled={!noteText.trim() || noteState === 'saving'}>
          {noteState === 'saving' ? 'Saving…' : 'Save note'}
        </Button>
        <label className="flex min-h-target items-center gap-2 text-small">
          <input type="checkbox" checked={notePrivate} onChange={(e) => setNotePrivate(e.target.checked)} className="h-4 w-4 accent-[rgb(var(--primary))]" />
          Only me
        </label>
        <span className="text-caption text-muted-foreground">{notePrivate ? 'Private: only you will see it.' : 'Visible to your firm’s recruiters.'}</span>
      </div>
      {noteState === 'error' ? (
        <p className="mt-1 text-small text-danger" role="alert">
          {noteError}
        </p>
      ) : null}
      <ul className="mt-3 flex flex-col gap-3" role="list">
        {(current?.notes ?? []).map((n) => (
          <li key={n.id} className="text-small">
            <p className="whitespace-pre-wrap">{n.body}</p>
            <p className="text-caption text-muted-foreground">
              {n.authorUserId === me ? 'You' : `Colleague ${n.authorUserId.slice(0, 4)}`} · {ago(n.createdAt, now)} ago
              {n.visibility === 'PRIVATE' ? ' · private' : ''}
            </p>
          </li>
        ))}
      </ul>
      </div>
      ) : null}
      {current && current.timeline.length > 0 ? (
        <details className="mt-4">
          <summary className="cursor-pointer text-small text-muted-foreground">History ({current.timeline.length})</summary>
          <ol className="mt-2 flex flex-col gap-1" role="list">
            {current.timeline.map((t) => (
              <li key={t.id} className="text-caption text-muted-foreground">
                <span className="tabular-nums">{new Date(t.createdAt).toLocaleString()}</span> · {t.summary ?? t.entryType}
              </li>
            ))}
          </ol>
        </details>
      ) : null}
    </div>
  );

  const resumePanel = (
    <ResumeView
      key={row.applicationId}
      ref={resumeRef}
      resume={current?.resume ?? null}
      resumeError={current?.resumeError ?? null}
      loading={!current}
      findings={findings}
      active={active?.passage ?? null}
      flashKey={flashKey}
      injected={injected.length}
      onMouseUp={onResumeMouseUp}
      returnTo={returnTo !== null ? backToReading : null}
      activeLabel={active?.label ?? null}
      selection={selection}
      profileHref={`/recruiter/candidates/${row.candidateId}`}
    />
  );

  return (
    <section aria-labelledby="detail-name" className="flex h-full min-h-0 flex-col" data-app={row.applicationId}>
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
      {header}
      {/* Resume first, requirements and notes beside it (docs/10-recruiter-ux/review-redesign/layout-decision.md).
          Both outside reviewers picked the wide central resume on 2026-12-17; the queue keeps A's progress columns.
          Source order matches what the eye reads, so Tab moves resume -> requirements -> notes. */}
      {/* Below lg the two panels stack: the resume keeps its own reading window (most of the screen) and
          the requirements follow it, in one scrolling column. */}
      <div className="grid min-h-0 flex-1 max-lg:overflow-y-auto lg:grid-cols-[1fr_minmax(300px,348px)] 2xl:grid-cols-[1fr_400px]">
        <div className="min-h-0 max-lg:h-[65vh]">{resumePanel}</div>
        <div className="min-h-0 border-border/70 lg:overflow-y-auto lg:border-l">
          {requirementsPanel}
          {notesPanel}
        </div>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ requirement item

function RequirementItem({
  req,
  finding,
  check,
  saving,
  error,
  selection,
  activeQuote,
  onCite,
  onSave,
}: {
  req: Requirement;
  finding: Finding | null;
  check: Check | undefined;
  saving: 'saving' | 'error' | undefined;
  error: string | undefined;
  selection: Passage | null;
  activeQuote: Passage | null;
  onCite: (p: Passage) => void;
  onSave: (b: Partial<Check> & { status: Check['status'] }) => void;
}) {
  const [asking, setAsking] = React.useState(false);
  const [question, setQuestion] = React.useState('');
  const decided = check && check.status !== 'OPEN' ? check.status : null;
  const label = finding ? statusLabel(finding.status) : null;
  const evidence: Passage | null =
    (check?.evidenceQuote && check.evidenceStart !== null && check.evidenceEnd !== null
      ? { start: check.evidenceStart, end: check.evidenceEnd, quote: check.evidenceQuote }
      : null) ?? null;
  const verifyWith = selection ?? (finding?.status === 'supported' || finding?.status === 'unclear' || finding?.status === 'contradicts' ? finding.passages[0] : null) ?? null;

  const tone =
    decided === 'VERIFIED'
      ? 'text-success'
      : decided === 'CLARIFY'
        ? 'text-warning'
        : decided === 'NOT_SHOWN'
          ? 'text-muted-foreground'
          : finding?.status === 'supported'
            ? 'text-foreground'
            : finding?.status === 'contradicts'
              ? 'text-danger'
              : finding?.status === 'unclear'
                ? 'text-warning'
                : 'text-muted-foreground';
  const icon = decided === 'VERIFIED' ? 'check' : decided === 'CLARIFY' ? 'help' : decided === 'NOT_SHOWN' ? 'minus' : (label?.icon ?? 'minus');

  return (
    <li className="border-t border-border/70 px-4 py-3 first:border-t-0 sm:px-5" data-requirement={req.key}>
      <div className="flex items-start gap-2">
        <span className={cn('mt-0.5 shrink-0', tone)} aria-hidden>
          <Icon name={icon as 'check'} size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold leading-5">
            {req.text}
            <span className="ml-2 text-caption font-normal text-muted-foreground">{req.kind === 'ESSENTIAL' ? 'Essential' : 'Preferred'}</span>
          </p>
          {decided ? (
            <p className={cn('text-small', tone)}>
              {decided === 'VERIFIED' ? 'Verified by a person' : decided === 'CLARIFY' ? 'Question to ask' : 'Not shown on the resume'}
              {finding ? <span className="text-muted-foreground"> · finder: {label?.label.toLowerCase()}</span> : null}
            </p>
          ) : finding ? (
            <p className={cn('text-small', tone)}>
              <span className="font-semibold">{label?.label}.</span> <span className="text-foreground">{finding.reason}</span>
            </p>
          ) : (
            <p className="h-5 w-40 animate-pulse rounded bg-muted" aria-label="Checking the resume" />
          )}

          {(evidence ? [evidence] : (finding?.passages ?? [])).slice(0, 2).map((p) => (
            <button
              key={`${p.start}-${p.end}`}
              type="button"
              onClick={() => onCite(p)}
              aria-pressed={activeQuote?.start === p.start && activeQuote?.end === p.end}
              className={cn(
                'mt-1 block w-full rounded-md border-l-2 px-2 py-1 text-left text-small text-foreground transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                activeQuote?.start === p.start ? 'border-accent-ink bg-highlight' : 'border-border bg-muted hover:bg-highlight/60',
              )}
            >
              {/* Names the requirement for screen readers while keeping the visible words in the name (WCAG 2.5.3). */}
              <span className="sr-only">For {req.text}: </span>
              <span className="line-clamp-2">“{p.quote.replace(/^[-•*]\s*/, '')}”</span>
              <span className="text-caption text-muted-foreground">Show in resume</span>
            </button>
          ))}
          {check?.status === 'CLARIFY' && check.questionText && !asking ? <p className="mt-1 text-small italic">“{check.questionText}”</p> : null}

          {asking ? (
            <div className="status-in mt-2">
              <label htmlFor={`q-${req.key}`} className="text-label">
                Question to clarify (edit freely)
              </label>
              <Textarea id={`q-${req.key}`} value={question} onChange={(e) => setQuestion(e.target.value)} rows={2} maxLength={600} className="mt-1" autoFocus aria-describedby={`q-${req.key}-note`} />
              <p id={`q-${req.key}-note`} className="mt-1 text-caption text-muted-foreground">
                Kept on this application for you to ask later. Nothing is sent to the candidate.
              </p>
              <div className="mt-1 flex gap-2">
                <Button
                  size="sm"
                  disabled={!question.trim() || saving === 'saving'}
                  onClick={() => {
                    onSave({ status: 'CLARIFY', questionText: question.trim(), evidenceQuote: finding?.passages[0]?.quote, evidenceStart: finding?.passages[0]?.start, evidenceEnd: finding?.passages[0]?.end });
                    setAsking(false);
                  }}
                >
                  Save question
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>
                  Discard
                </Button>
              </div>
            </div>
          ) : (
            <div className="mt-2 flex flex-wrap gap-1" role="group" aria-label={`Decide: ${req.text}`}>
              <DecisionButton
                active={decided === 'VERIFIED'}
                disabled={!verifyWith || saving === 'saving' || finding?.status === 'unreadable'}
                title={verifyWith ? (selection ? 'Verify using the text you selected' : 'Verify using the linked passage') : 'Select the supporting text in the resume first'}
                onClick={() => verifyWith && onSave({ status: 'VERIFIED', evidenceQuote: verifyWith.quote, evidenceStart: verifyWith.start, evidenceEnd: verifyWith.end })}
              >
                {selection ? 'Verify with selection' : 'Verify'}
              </DecisionButton>
              <DecisionButton
                active={decided === 'CLARIFY'}
                disabled={saving === 'saving'}
                onClick={() => {
                  setQuestion(check?.questionText ?? finding?.suggestedQuestion ?? `Can you tell me more about: ${req.text}?`);
                  setAsking(true);
                }}
              >
                {decided === 'CLARIFY' ? 'Edit question' : 'Add question'}
              </DecisionButton>
              <DecisionButton active={decided === 'NOT_SHOWN'} disabled={saving === 'saving' || finding?.status === 'unreadable'} onClick={() => onSave({ status: 'NOT_SHOWN' })}>
                Not shown
              </DecisionButton>
              {decided ? (
                <DecisionButton active={false} disabled={saving === 'saving'} onClick={() => onSave({ status: 'OPEN' })}>
                  Clear
                </DecisionButton>
              ) : null}
              {saving === 'saving' ? <span className="self-center text-caption text-muted-foreground">Saving…</span> : null}
            </div>
          )}
          {error ? (
            <p className="mt-1 text-small text-danger" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      </div>
    </li>
  );
}

function DecisionButton({ active, children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { active: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      {...props}
      className={cn(
        'inline-flex h-control-sm items-center rounded-md border px-3 text-[13px] font-medium transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
        active ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-card text-foreground hover:bg-muted',
      )}
    >
      {children}
    </button>
  );
}

// ------------------------------------------------------------------ resume

const ResumeView = React.forwardRef<
  HTMLDivElement,
  {
    resume: ResumeText | null;
    resumeError: string | null;
    loading: boolean;
    findings: Finding[];
    active: Passage | null;
    flashKey: number;
    injected: number;
    onMouseUp: () => void;
    returnTo: (() => void) | null;
    activeLabel: string | null;
    selection: Passage | null;
    profileHref: string;
  }
>(function ResumeView({ resume, resumeError, loading, findings, active, flashKey, injected, onMouseUp, returnTo, activeLabel, selection, profileHref }, ref) {
  const text = resume?.text ?? '';
  const segments = React.useMemo(() => {
    // Cut points at every cited passage, so cited text can be marked without changing offsets.
    const marks = findings.flatMap((f) => f.passages);
    const cuts = new Set<number>([0, text.length]);
    for (const m of marks) {
      cuts.add(m.start);
      cuts.add(m.end);
    }
    if (active) {
      cuts.add(active.start);
      cuts.add(active.end);
    }
    const sorted = [...cuts].filter((c) => c >= 0 && c <= text.length).sort((a, b) => a - b);
    const out: Array<{ start: number; end: number; cited: boolean; isActive: boolean }> = [];
    for (let i = 0; i < sorted.length - 1; i++) {
      const s = sorted[i];
      const e = sorted[i + 1];
      if (e <= s) continue;
      out.push({
        start: s,
        end: e,
        cited: marks.some((m) => m.start <= s && m.end >= e),
        isActive: !!active && active.start <= s && active.end >= e,
      });
    }
    return out;
  }, [text, findings, active]);

  // Emphasis overlay for the cited passage: rectangles behind the text that fade out (opacity only).
  const textRef = React.useRef<HTMLDivElement>(null);
  const [pulse, setPulse] = React.useState<{ key: number; rects: Array<{ x: number; y: number; w: number; h: number }> } | null>(null);
  React.useLayoutEffect(() => {
    const root = textRef.current;
    if (!root || !active) {
      setPulse(null);
      return;
    }
    const base = root.getBoundingClientRect();
    const rects = [...root.querySelectorAll<HTMLElement>('[data-active-seg]')].flatMap((el) =>
      [...el.getClientRects()].map((r) => ({ x: r.left - base.left - 3, y: r.top - base.top - 1, w: r.width + 6, h: r.height + 2 })),
    );
    setPulse({ key: flashKey, rects });
  }, [active, flashKey, text]);

  let firstActive = true;
  return (
    <div className="flex h-full min-h-0 flex-col bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-4 py-2 sm:px-5">
        <h3 className="text-subheading">
          Resume
          {resume ? <span className="ml-2 text-caption font-normal text-muted-foreground">{resume.fileName}</span> : null}
        </h3>
        {returnTo ? (
          <Button size="sm" variant="outline" onClick={returnTo} className="status-in">
            <Icon name="arrow-left" size={14} /> Back to where you were reading
          </Button>
        ) : selection ? (
          <span className="text-caption text-muted-foreground status-in">Selected text can verify a requirement.</span>
        ) : null}
      </div>
      {injected > 0 ? (
        <p className="border-b border-warning/40 bg-warning-soft px-5 py-2 text-small text-warning" role="note">
          <Icon name="alert" size={14} className="mr-1 inline" />
          This resume contains text addressed to software. Insyght treats it as part of the document and does not follow it.
        </p>
      ) : null}
      <div
        ref={ref}
        className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6"
        tabIndex={0}
        aria-label={activeLabel ? `Resume, showing passage for ${activeLabel}` : 'Resume text'}
        onMouseUp={onMouseUp}
        onKeyUp={onMouseUp}
      >
        {loading ? (
          <div className="flex flex-col gap-2" aria-label="Loading resume">
            {Array.from({ length: 10 }, (_, i) => (
              <div key={i} className="h-4 animate-pulse rounded bg-muted" style={{ width: `${55 + ((i * 37) % 40)}%` }} />
            ))}
          </div>
        ) : resumeError ? (
          <p className="text-small text-danger" role="alert">
            {resumeError}
          </p>
        ) : !resume || resume.parserStatus !== 'PARSED' || !text.trim() ? (
          <div className="max-w-prose rounded-lg border border-dashed border-input p-4">
            <p className="flex items-center gap-2 text-subheading">
              <Icon name="file-x" /> The resume could not be read
            </p>
            <p className="mt-1 text-small text-muted-foreground">
              {resume?.parserError ?? 'No text came out of this file.'} Nothing on this page was checked against it, and missing evidence here
              says nothing about the person. Use Add question to ask for a text-based copy.
            </p>
            <Link href={profileHref} className="mt-2 inline-flex min-h-target items-center gap-1 text-small font-medium text-foreground underline underline-offset-2">
              Open candidate profile <Icon name="arrow-right" size={14} />
            </Link>
          </div>
        ) : (
          <div ref={textRef} className="relative isolate max-w-[72ch] whitespace-pre-wrap font-sans text-[14px] leading-[22px] text-foreground">
            {pulse
              ? pulse.rects.map((r, i) => (
                  <span
                    key={`${pulse.key}-${i}`}
                    aria-hidden
                    className="cite-pulse pointer-events-none absolute -z-10 rounded-[4px] bg-highlight ring-2 ring-accent-ink/55"
                    style={{ left: r.x, top: r.y, width: r.w, height: r.h }}
                  />
                ))
              : null}
            {segments.map((s) => {
              const isFirstActive = s.isActive && firstActive;
              if (s.isActive) firstActive = false;
              return (
                <span
                  key={s.start}
                  data-start={s.start}
                  data-active-seg={s.isActive ? 'true' : undefined}
                  data-active-cite={isFirstActive ? 'true' : undefined}
                  tabIndex={isFirstActive ? -1 : undefined}
                  className={cn(
                    s.isActive ? 'rounded-[3px] bg-highlight/60 outline-none' : s.cited ? 'underline decoration-border decoration-dotted decoration-1 underline-offset-[3px]' : undefined,
                  )}
                >
                  {text.slice(s.start, s.end)}
                </span>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
});

type OpenSections = { questions: boolean; notes: boolean };
const SECTIONS_KEY = 'insyght.review.sections';

/** Which side sections are open, remembered on this device. Both start open. */
function useOpenSections(): [OpenSections, (p: Partial<OpenSections>) => void] {
  const [open, setOpen] = React.useState<OpenSections>({ questions: true, notes: true });
  React.useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SECTIONS_KEY) ?? 'null');
      if (saved && typeof saved === 'object') setOpen((o) => ({ ...o, ...saved }));
    } catch {
      /* keep defaults */
    }
  }, []);
  const update = React.useCallback((p: Partial<OpenSections>) => {
    setOpen((o) => {
      const n = { ...o, ...p };
      try {
        localStorage.setItem(SECTIONS_KEY, JSON.stringify(n));
      } catch {
        /* private mode: still works for this visit */
      }
      return n;
    });
  }, []);
  return [open, update];
}

function SectionToggle({ id, open, onToggle, children }: { id: string; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <h3 className="text-subheading">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
        className="-ml-1 flex min-h-target w-full items-center gap-1.5 rounded-md px-1 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon name="chevron-down" size={14} className={cn('shrink-0 transition-transform duration-fast motion-reduce:transition-none', !open && '-rotate-90')} />
        {children}
      </button>
    </h3>
  );
}
