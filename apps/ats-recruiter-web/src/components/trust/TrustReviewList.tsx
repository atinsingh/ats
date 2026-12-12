'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@jobocate/ui';
import {
  levelText,
  signalText,
  type ReviewOutcome,
  type TrustReviewItem,
} from '../../lib/trust/review';

const TONE = {
  danger: 'bg-danger-soft text-danger',
  warning: 'bg-warning-soft text-warning',
} as const;

/**
 * People whose Trust needs a closer look, found when their resume was read. "Real concern" and
 * "Looks fine" record what the recruiter concluded (IATS-236) and take the person off this list;
 * neither changes anything about them, and new signals bring them back.
 */
export function TrustReviewList({
  baseUrl,
  initial,
}: {
  baseUrl: string;
  initial: TrustReviewItem[];
}) {
  const [items, setItems] = useState(initial);
  const [problem, setProblem] = useState('');

  async function seen(id: string, outcome: ReviewOutcome) {
    setProblem('');
    try {
      const res = await fetch(
        `${baseUrl}/api/v1/candidates/${encodeURIComponent(id)}/trust-review/seen`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ outcome }),
        },
      );
      if (!res.ok) throw new Error(String(res.status));
      setItems((xs) => xs.filter((x) => x.candidateProfileId !== id));
    } catch {
      setProblem('Could not save what you concluded. Try again.');
    }
  }

  if (items.length === 0) {
    return (
      <p className="rounded-xl bg-card p-6 text-sm text-muted-foreground shadow-card">
        Nobody needs a closer look right now. New resumes are checked as they arrive.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {problem ? <p className="text-sm text-danger">{problem}</p> : null}
      <ul className="flex flex-col gap-3" role="list">
        {items.map((i) => {
          const l = levelText(i.level);
          return (
            <li
              key={i.candidateProfileId}
              className="flex flex-wrap items-start gap-4 rounded-xl bg-card p-4 shadow-card"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/recruiter/candidates/${i.candidateProfileId}`}
                    className="font-semibold text-foreground hover:underline"
                  >
                    {i.fullName || 'Unnamed candidate'}
                  </Link>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TONE[l.tone]}`}>
                    {l.label}
                  </span>
                </div>
                <ul className="mt-2 flex flex-wrap gap-2 text-xs text-muted-foreground">
                  {i.signalCodes.map((c) => (
                    <li key={c} className="rounded-full bg-muted px-2 py-0.5">
                      {signalText(c)}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-muted-foreground">
                  Checked {new Date(i.computedAt).toLocaleString('en-CA')}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => seen(i.candidateProfileId, 'CLEARED')}>
                  Looks fine
                </Button>
                <Button variant="secondary" onClick={() => seen(i.candidateProfileId, 'CONCERN')}>
                  Real concern
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
