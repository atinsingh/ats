'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import type { CandidateSummary } from '@jobocate/api-sdk';
import { Badge, Button, Card, Icon, Input } from '@jobocate/ui';

import { sameNameOthers, searchCandidates } from '../../lib/candidates/search';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

export function CandidateList({ candidates }: { candidates: CandidateSummary[] }) {
  const [query, setQuery] = useState('');
  const [onlySame, setOnlySame] = useState(false);
  const same = useMemo(() => sameNameOthers(candidates), [candidates]);
  const results = useMemo(() => {
    const found = searchCandidates(candidates, query);
    return onlySame ? found.filter((c) => same.has(c.id)) : found;
  }, [candidates, query, onlySame, same]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:max-w-md">
          <Icon
            name="search"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            aria-label="Search candidates"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Name, headline or email"
            className="pl-9"
          />
        </div>
        {same.size ? (
          <Button
            variant={onlySame ? 'default' : 'outline'}
            aria-pressed={onlySame}
            onClick={() => setOnlySame((v) => !v)}
          >
            Same names ({same.size})
          </Button>
        ) : null}
        <p className="text-sm text-muted-foreground sm:ml-auto" aria-live="polite">
          <span className="font-semibold tabular-nums text-foreground">{results.length}</span> of{' '}
          <span className="tabular-nums">{candidates.length}</span>
        </p>
      </div>

      <Card asChild>
        <section aria-label="Candidates" className="overflow-hidden">
          {results.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              {query.trim() ? `No one matches “${query.trim()}”.` : 'No one matches.'}{' '}
              <Button
                variant="link"
                onClick={() => {
                  setQuery('');
                  setOnlySame(false);
                }}
              >
                Clear search
              </Button>
            </div>
          ) : (
            <ul role="list" className="divide-y divide-border">
              {results.map((c) => (
                <li key={c.id}>
                  <Link
                    href={`/recruiter/candidates/${encodeURIComponent(c.id)}`}
                    className="flex min-h-target items-center gap-3 px-4 py-3 transition-colors duration-fast hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                  >
                    <span
                      aria-hidden="true"
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-caption font-semibold text-muted-foreground"
                    >
                      {initials(c.fullName)}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="flex min-w-0 flex-wrap items-center gap-x-2">
                        <span className="truncate text-sm font-medium">{c.fullName}</span>
                        {same.has(c.id) ? (
                          <Badge variant="warning" className="shrink-0">
                            Same name as {same.get(c.id)} other{same.get(c.id) === 1 ? '' : 's'}
                          </Badge>
                        ) : null}
                      </span>
                      <span className="truncate text-caption text-muted-foreground">
                        {c.headline || 'No headline yet'}
                      </span>
                      <span className="truncate text-caption text-muted-foreground sm:hidden">
                        {c.email}
                      </span>
                    </span>
                    <span className="hidden truncate text-caption text-foreground sm:block">
                      {c.email}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </Card>
    </div>
  );
}
