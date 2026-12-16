'use client';

import { useMemo, useState } from 'react';
import {
  Button,
  Card,
  Checkbox,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
} from '@jobocate/ui';

import {
  buildDigest,
  DIGEST_TIMES,
  formatTime,
  nextSendLabel,
  type DigestInputs,
  type DigestSettings,
} from '../../lib/digest/digest';

/**
 * Morning digest settings and a live preview of what today's digest says. Settings are not stored
 * yet and nothing is emailed until the firm's mail provider is connected; the card says so.
 */
export function DigestCard({
  initial,
  inputs,
  firstName,
  now,
}: {
  initial: DigestSettings;
  inputs: DigestInputs;
  firstName: string;
  /** ISO time the page was rendered, so server and client agree. */
  now: string;
}) {
  const [settings, setSettings] = useState(initial);
  const [announce, setAnnounce] = useState('');
  const digest = useMemo(() => buildDigest(inputs, firstName), [inputs, firstName]);
  const next = nextSendLabel(settings, new Date(now));

  return (
    <Card asChild>
      <section aria-labelledby="digest-title" className="flex min-w-0 flex-col gap-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="digest-title" className="font-display text-[22px] leading-7">
              Morning digest
            </h2>
            <p className="text-caption text-muted-foreground">
              One short email from your AI Employees with only what needs you today.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Switch
              id="digest-on"
              checked={settings.on}
              onCheckedChange={(on) => setSettings((s) => ({ ...s, on }))}
            />
            <Label htmlFor="digest-on" className="text-sm font-semibold">
              {settings.on ? 'On' : 'Off'}
            </Label>
          </div>
        </div>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1 text-sm">
              <Label htmlFor="digest-time" className="font-semibold">
                Send at
              </Label>
              <Select
                value={settings.time}
                disabled={!settings.on}
                onValueChange={(time) => setSettings((s) => ({ ...s, time }))}
              >
                <SelectTrigger id="digest-time">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DIGEST_TIMES.map((t) => (
                    <SelectItem key={t} value={t}>
                      {formatTime(t)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span className="text-caption text-muted-foreground">
                Your time ({settings.timeZone.replace('_', ' ')})
              </span>
            </div>
            <label className="flex items-start gap-2 text-sm">
              <Checkbox
                className="mt-0.5"
                disabled={!settings.on}
                checked={settings.weekdaysOnly}
                onCheckedChange={(c) => setSettings((s) => ({ ...s, weekdaysOnly: c === true }))}
              />
              <span>Weekdays only</span>
            </label>
            <p className="text-sm">
              <span className="font-semibold">Next digest: </span>
              {next ?? 'off'}
            </p>
            <p className="text-caption text-muted-foreground">
              Email delivery starts when your firm&apos;s mail provider is connected. Until then,
              this preview is the digest.
            </p>
            <div className="flex justify-end">
              <Button
                className="min-h-target"
                onClick={() =>
                  setAnnounce('Saved for this visit. Digest settings are not stored yet.')
                }
              >
                Save
              </Button>
            </div>
            <p role="status" className="min-h-5 text-caption text-muted-foreground">
              {announce}
            </p>
          </div>

          <div
            aria-label="Preview of today's digest"
            role="region"
            className="rounded-lg border border-border bg-background p-4 text-sm"
          >
            <p className="text-caption text-muted-foreground">Subject</p>
            <p className="mb-3 font-semibold">{digest.subject}</p>
            <p className="mb-3">{digest.greeting}</p>
            {digest.sections.length ? (
              <ul className="flex flex-col gap-3">
                {digest.sections.map((s) => (
                  <li key={s.id}>
                    <a
                      href={s.href}
                      className="font-semibold underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {s.title}
                    </a>
                    {s.items.length ? (
                      <ul className="mt-1 list-disc pl-5 text-muted-foreground">
                        {s.items.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      </section>
    </Card>
  );
}
