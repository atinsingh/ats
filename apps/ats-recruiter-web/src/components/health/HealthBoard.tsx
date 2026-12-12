import Link from 'next/link';
import type { Section, Tone } from '../../lib/health/health';
import { Card } from '@jobocate/ui';

const FIGURE: Record<Tone, string> = {
  ok: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  neutral: 'text-foreground',
};

const DOT: Record<Tone, string> = {
  ok: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  neutral: 'bg-muted-foreground',
};

const TONE_LABEL: Record<Tone, string> = {
  ok: 'Looks good',
  warning: 'Worth a look',
  danger: 'Needs attention',
  neutral: 'For reference',
};

/** The Database Health Report: one card per section, headline number first, then the facts behind it. */
export function HealthBoard({
  sections,
  generatedAt,
}: {
  sections: Section[];
  generatedAt: string;
}) {
  const when = new Date(generatedAt);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 md:grid-cols-2">
        {sections.map((s) => (
          <Card asChild key={s.id}>
            <section
              aria-labelledby={`health-${s.id}`}
              className="flex min-w-0 flex-col gap-3 p-5 sm:p-6"
            >
              <div className="flex items-center justify-between gap-3">
                <h2 id={`health-${s.id}`} className="font-display text-[20px] leading-7">
                  {s.title}
                </h2>
                <span className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <span className={`h-2 w-2 rounded-full ${DOT[s.tone]}`} aria-hidden />
                  {TONE_LABEL[s.tone]}
                </span>
              </div>
              <p className="flex flex-wrap items-baseline gap-x-2">
                <span className={`text-3xl font-semibold tabular-nums ${FIGURE[s.tone]}`}>
                  {s.figure}
                </span>
                <span className="text-sm text-muted-foreground">{s.figureLabel}</span>
              </p>
              <p className="text-sm">{s.summary}</p>
              {s.facts.length > 0 ? (
                <dl className="flex flex-col divide-y divide-border text-sm">
                  {s.facts.map((f) => (
                    <div key={f.label} className="flex items-baseline justify-between gap-4 py-1.5">
                      <dt className="min-w-0 break-words text-muted-foreground">{f.label}</dt>
                      <dd className="shrink-0 font-semibold tabular-nums">{f.value}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
              {s.href ? (
                <Link
                  href={s.href.url}
                  className="text-sm font-semibold text-primary hover:underline"
                >
                  {s.href.label}
                </Link>
              ) : null}
            </section>
          </Card>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        Flags are reasons to look closer, not a verdict about anyone. Counted{' '}
        {Number.isNaN(when.getTime())
          ? 'just now'
          : when.toLocaleString('en-CA', {
              dateStyle: 'medium',
              timeStyle: 'short',
              timeZone: 'America/Toronto',
            })}
      </p>
    </div>
  );
}
