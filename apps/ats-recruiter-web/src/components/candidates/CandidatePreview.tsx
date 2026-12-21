'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Button, Skeleton } from '@jobocate/ui';

import { markParts, orderText, type Person } from '../../lib/candidates/workbench';

interface Resume {
  fileName: string;
  text: string | null;
  skills: string[];
  totalExperienceYears: number | null;
}
type Loaded = Resume | 'none' | 'failed';

/** Holding an arrow key flicks past people; only the one you stop on is fetched. */
const SETTLE_MS = 160;
const cache = new Map<string, Resume | 'none'>();

function useResume(base: string, id: string): Loaded | null {
  const [state, setState] = useState<{ id: string; value: Loaded } | null>(null);
  useEffect(() => {
    if (cache.has(id)) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      let value: Loaded = 'failed';
      try {
        const res = await fetch(`${base}/api/v1/candidates/${encodeURIComponent(id)}/resume`, {
          signal: abort.signal,
        });
        if (res.status === 404) value = 'none';
        else if (res.ok) value = (await res.json()) as Resume;
      } catch {
        if (abort.signal.aborted) return;
      }
      if (value !== 'failed') cache.set(id, value);
      setState({ id, value });
    }, SETTLE_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [base, id]);
  return cache.get(id) ?? (state?.id === id ? state.value : null);
}

function Marked({ text, terms }: { text: string; terms: string[] }) {
  return markParts(text, terms).map((p, i) =>
    p.hit ? (
      <mark key={i} className="rounded-[3px] bg-highlight px-0.5 text-foreground">
        {p.text}
      </mark>
    ) : (
      p.text
    ),
  );
}

/** One person, read beside the list: where they stand, then the resume with your words marked. */
export function CandidatePreview({
  person,
  terms,
  base,
  onAdd,
}: {
  person: Person;
  terms: string[];
  /** Same-origin address of candidate-service. */
  base: string;
  onAdd: () => void;
}) {
  const resume = useResume(base, person.id);
  return (
    <div className="flex flex-col gap-5 p-5">
      <div className="flex flex-col gap-1 pr-10">
        <p className="text-title">{person.fullName}</p>
        <p className="text-sm text-muted-foreground">{person.headline ?? 'No headline'}</p>
        <p className="break-words text-sm text-muted-foreground">
          {[person.city, person.email].filter(Boolean).join(', ')}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={onAdd}>Add to a job</Button>
        <Button asChild variant="outline">
          <Link href={`/recruiter/candidates/${encodeURIComponent(person.id)}`} prefetch={false}>
            Open profile
          </Link>
        </Button>
      </div>

      <section aria-label="Open orders" className="flex flex-col gap-1">
        <h3 className="text-subheading">Open orders</h3>
        {person.orders === null ? (
          <p className="text-sm text-muted-foreground">Could not be loaded.</p>
        ) : person.orders.length === 0 ? (
          <p className="text-sm text-muted-foreground">Not on any open order.</p>
        ) : (
          <ul>
            {person.orders.map((o) => (
              <li key={o.applicationId}>
                <Link
                  href={`/recruiter/candidates/${person.id}?app=${o.applicationId}`}
                  prefetch={false}
                  className="inline-flex min-h-8 items-center text-sm underline-offset-4 hover:underline"
                >
                  {orderText(o)}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Resume" aria-busy={resume === null} className="flex flex-col gap-3">
        <h3 className="text-subheading">Resume</h3>
        {resume === null ? (
          <div className="flex flex-col gap-2">
            <span className="sr-only">Loading the resume</span>
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-11/12" />
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="h-4 w-full" />
          </div>
        ) : resume === 'none' ? (
          <p className="text-sm text-muted-foreground">No resume on file.</p>
        ) : resume === 'failed' ? (
          <p className="text-sm text-danger">The resume could not be loaded. Select them again.</p>
        ) : (
          <>
            <p className="text-sm">
              {resume.totalExperienceYears === null
                ? 'Years of experience not found in the resume.'
                : `${resume.totalExperienceYears} years of experience, read from the resume.`}
            </p>
            {resume.skills.length ? (
              <p className="text-sm">
                <span className="font-semibold">Skills:</span>{' '}
                <Marked text={resume.skills.join(', ')} terms={terms} />
              </p>
            ) : null}
            {resume.text?.trim() ? (
              <div className="whitespace-pre-wrap break-words border-t border-border pt-3 text-[15px] leading-6">
                <Marked text={resume.text} terms={terms} />
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                The text of {resume.fileName} could not be read. Open the profile to see the file.
              </p>
            )}
          </>
        )}
      </section>
    </div>
  );
}
