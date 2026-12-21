'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createJobocateClient } from '@jobocate/api-sdk';
import { Button } from '@jobocate/ui';

import { rewriteProblem } from '../../lib/ai-recruiter/draft';

const WAIT_MS = 45_000;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Asks the model to reword the note in the box. It is sent the note and the job title, never the
 * person's name, and its answer lands in the box for the recruiter to read, edit or undo.
 */
export function RewriteNote({
  apiBase,
  candidateId,
  name,
  jobId,
  jobTitle,
  text,
  onChange,
}: {
  apiBase: string;
  candidateId: string;
  name: string;
  jobId: string;
  jobTitle: string;
  text: string;
  onChange: (text: string) => void;
}) {
  const api = useMemo(
    () => createJobocateClient({ baseUrl: apiBase, getTenantId: () => undefined }).aiArtifacts,
    [apiBase],
  );
  const latest = useRef(text);
  useEffect(() => {
    latest.current = text;
  }, [text]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [undo, setUndo] = useState<{ before: string; after: string } | null>(null);

  async function rewrite() {
    setBusy(true);
    setMessage('');
    setUndo(null);
    try {
      let draft = await api.request({
        kind: 'CANDIDATE_SUMMARY',
        subjectEntityType: 'CANDIDATE_PROFILE',
        subjectEntityId: candidateId,
        relatedJobId: jobId,
        inputs: { audience: 'client', job_title: jobTitle, facts: text },
      });
      const until = Date.now() + WAIT_MS;
      while (draft.status === 'DRAFT' && Date.now() < until) {
        await pause(1500);
        draft = await api.get(draft.id);
      }
      const after = draft.outputText?.trim() ?? '';
      const problem =
        draft.status === 'DRAFT' || draft.status === 'FAILED'
          ? 'The AI did not answer, so your text was kept.'
          : latest.current !== text
            ? 'You changed the text while the AI was writing, so yours was kept.'
            : rewriteProblem(text, after);
      if (problem) setMessage(problem);
      else {
        onChange(after);
        setUndo({ before: text, after });
        setMessage('Rewritten by AI. Read it before you share it.');
      }
    } catch {
      setMessage('The AI could not be reached, so your text was kept.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
      <Button variant="link" onClick={rewrite} disabled={busy || !text.trim()}>
        {busy ? 'Rewriting…' : 'Rewrite with AI'}
        <span className="sr-only"> what the client reads about {name}</span>
      </Button>
      {undo && undo.after === text ? (
        <Button
          variant="link"
          onClick={() => {
            onChange(undo.before);
            setUndo(null);
            setMessage('');
          }}
        >
          Undo<span className="sr-only"> the rewrite about {name}</span>
        </Button>
      ) : null}
      <p role="status" className="text-muted-foreground">
        {message}
      </p>
    </div>
  );
}
