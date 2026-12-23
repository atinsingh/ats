'use client';

import { useId, useMemo, useState } from 'react';
import { createJobocateClient, type CandidateNameDisplay } from '@jobocate/api-sdk';
import { Card } from '@jobocate/ui';

import { serviceMessage } from '../../lib/submittals/form';

const CHOICES: readonly [CandidateNameDisplay, string, string][] = [
  ['FULL', 'Full names', 'The client reads each person’s name as you share it.'],
  [
    'INITIALS',
    'Initials only',
    'The client reads “D. C.” and the name is taken out of your text, until they ask to interview.',
  ],
];

/**
 * IATS-271: how this client sees people on the shortlist links made from now on. Links already sent
 * keep what they were made with. The service enforces it; this only changes the client's setting.
 */
export function NameDisplaySetting({
  apiBase,
  tenantId,
  clientId,
  value,
  responsiveness,
}: {
  apiBase: string;
  tenantId: string;
  clientId: string;
  value: CandidateNameDisplay;
  /** "Usually answers in about 2 days · 1 late in 90 days", or null with no links yet. */
  responsiveness: string | null;
}) {
  const id = useId();
  const api = useMemo(
    () => createJobocateClient({ baseUrl: apiBase, getTenantId: () => tenantId }),
    [apiBase, tenantId],
  );
  const [current, setCurrent] = useState(value);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function choose(next: CandidateNameDisplay) {
    if (next === current || busy) return;
    const before = current;
    setCurrent(next);
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await api.clients.update(clientId, { candidateNameDisplay: next });
      setSaved(true);
    } catch (e) {
      setCurrent(before);
      setError(serviceMessage(e, 'The setting was not saved. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card asChild>
      <section aria-labelledby={`${id}-title`} className="flex flex-col gap-3 p-5 sm:p-6">
        <h2 id={`${id}-title`} className="text-section-title">
          Shortlists
        </h2>
        {responsiveness ? <p className="text-sm">{responsiveness}</p> : null}
        <fieldset className="flex flex-col gap-2" disabled={busy}>
          <legend className="text-sm font-medium">
            How this client sees people you put forward
          </legend>
          {CHOICES.map(([v, label, hint]) => (
            <label key={v} className="flex items-start gap-2 text-sm">
              <input
                type="radio"
                name={`${id}-display`}
                value={v}
                checked={current === v}
                onChange={() => void choose(v)}
                aria-describedby={`${id}-${v}`}
                className="mt-1 size-4 accent-primary focus-visible:ring-2 focus-visible:ring-ring"
              />
              <span>
                <span className="font-medium">{label}</span>
                <span id={`${id}-${v}`} className="block text-caption text-muted-foreground">
                  {hint}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
        <p className="text-caption text-muted-foreground" aria-live="polite">
          {saved ? 'Saved. Links already sent keep how they were made.' : ''}
        </p>
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
      </section>
    </Card>
  );
}
