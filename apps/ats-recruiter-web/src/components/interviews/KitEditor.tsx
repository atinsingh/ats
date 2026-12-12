'use client';

import { useState } from 'react';
import {
  Button,
  Card,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '@jobocate/ui';
import type {
  InterviewFocusArea,
  InterviewKit,
  InterviewKitInput,
  InterviewType,
} from '@jobocate/api-sdk';
import {
  MAX_AREAS,
  RUBRIC_LEVELS,
  TYPE_TEXT,
  cleanKit,
  emptyArea,
  keyFromName,
  kitProblem,
} from '../../lib/interviews/platform';
import { Messages, useInterviewApi } from './useInterviewApi';

type Props = {
  baseUrl: string;
  tenantId: string;
  userId: string;
  jobId: string;
  initialLoop: InterviewKit[];
  library: InterviewKit[];
};

const TYPES = Object.keys(TYPE_TEXT) as InterviewType[];

function blankKit(jobId: string, position: number): InterviewKitInput {
  return {
    jobId,
    name: '',
    position,
    interviewType: 'VIDEO',
    durationMinutes: 45,
    focusAreas: [emptyArea()],
  };
}

/**
 * A job's interview loop: one kit per round, each with focus areas, questions and a 1 to 4
 * rubric. Kits can be copied from the firm's library. Kits say what to assess; people decide.
 */
export function KitEditor({ baseUrl, tenantId, userId, jobId, initialLoop, library }: Props) {
  const api = useInterviewApi(baseUrl, tenantId, userId);
  const [loop, setLoop] = useState(initialLoop);
  const [editing, setEditing] = useState<{ id: string | null; kit: InterviewKitInput } | null>(
    null,
  );
  const [copyFrom, setCopyFrom] = useState(library[0]?.id ?? '');

  async function save() {
    if (!editing) return;
    const problem = kitProblem(editing.kit);
    if (problem) {
      api.setProblem(problem);
      return;
    }
    const body = JSON.stringify(cleanKit(editing.kit));
    const saved = editing.id
      ? await api.call<InterviewKit>('save', `/api/v1/interview-kits/${editing.id}`, {
          method: 'PUT',
          body,
        })
      : await api.call<InterviewKit>('save', `/api/v1/interview-kits`, { method: 'POST', body });
    if (!saved) return;
    setLoop((l) =>
      [...l.filter((k) => k.id !== saved.id), saved].sort((a, b) => a.position - b.position),
    );
    setEditing(null);
    api.setNotice(`Saved ${saved.name}.`);
  }

  async function copy() {
    if (!copyFrom) return;
    const created = await api.call<InterviewKit>(
      'copy',
      `/api/v1/interview-kits/${copyFrom}/copy`,
      {
        method: 'POST',
        body: JSON.stringify({ jobId }),
      },
    );
    if (!created) return;
    setLoop((l) => [...l, created]);
    api.setNotice(
      `Added ${created.name} as round ${loop.length + 1}. Edit it for this job; the library copy stays as it was.`,
    );
  }

  async function remove(k: InterviewKit) {
    const ok = await api.call<unknown>(k.id, `/api/v1/interview-kits/${k.id}`, {
      method: 'DELETE',
    });
    if (ok === null) return;
    setLoop((l) => l.filter((x) => x.id !== k.id));
    api.setNotice(`Removed ${k.name}. Interviews already booked with it keep it.`);
  }

  return (
    <div className="flex flex-col gap-6">
      <Messages problem={api.problem} notice={api.notice} />

      <Card asChild>
        <section className="flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="loop-title">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="loop-title" className="font-display text-[22px] leading-7">
              Interview loop
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              {library.length ? (
                <>
                  <label className="sr-only" htmlFor="copy-from">
                    Copy a kit from the library
                  </label>
                  <Select value={copyFrom} onValueChange={(v) => setCopyFrom(v)}>
                    <SelectTrigger id="copy-from" className="w-auto">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {library.map((k) => (
                        <SelectItem key={k.id} value={k.id}>
                          {k.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button variant="outline" disabled={api.busy === 'copy'} onClick={copy}>
                    Add from library
                  </Button>
                </>
              ) : null}
              <Button onClick={() => setEditing({ id: null, kit: blankKit(jobId, loop.length) })}>
                New round
              </Button>
            </div>
          </div>
          {loop.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No rounds yet. Each round gets focus areas and a rubric, so every interviewer scores
              the same things the same way.
            </p>
          ) : (
            <ol className="divide-y divide-border">
              {loop.map((k, i) => (
                <li
                  key={k.id}
                  className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex flex-col gap-0.5">
                    <span className="text-sm font-medium">
                      Round {i + 1}: {k.name}
                    </span>
                    <span className="text-caption text-muted-foreground">
                      {TYPE_TEXT[k.interviewType]}, {k.durationMinutes} minutes.{' '}
                      {k.focusAreas.map((a) => a.name).join(', ')}.
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      onClick={() => setEditing({ id: k.id, kit: { ...k, jobId } })}
                    >
                      Edit
                    </Button>
                    <Button variant="ghost" disabled={api.busy === k.id} onClick={() => remove(k)}>
                      Remove
                    </Button>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>
      </Card>

      {editing ? (
        <KitForm
          value={editing.kit}
          onChange={(kit) => setEditing({ ...editing, kit })}
          onCancel={() => setEditing(null)}
          onSave={save}
          saving={api.busy === 'save'}
        />
      ) : null}
    </div>
  );
}

function KitForm({
  value,
  onChange,
  onCancel,
  onSave,
  saving,
}: {
  value: InterviewKitInput;
  onChange: (k: InterviewKitInput) => void;
  onCancel: () => void;
  onSave: () => void;
  saving: boolean;
}) {
  const setArea = (i: number, a: InterviewFocusArea) =>
    onChange({ ...value, focusAreas: value.focusAreas.map((x, j) => (j === i ? a : x)) });
  return (
    <Card asChild>
      <section className="flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="kit-form-title">
        <h2 id="kit-form-title" className="font-display text-[22px] leading-7">
          {value.name.trim() || 'New round'}
        </h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="flex flex-col gap-1 text-sm sm:col-span-1">
            Name
            <Input
              value={value.name}
              maxLength={120}
              onChange={(e) => onChange({ ...value, name: e.target.value })}
            />
          </label>
          <div className="flex flex-col gap-1 text-sm">
            <Label htmlFor="kit-type">Type</Label>
            <Select
              value={value.interviewType}
              onValueChange={(v) => onChange({ ...value, interviewType: v as InterviewType })}
            >
              <SelectTrigger id="kit-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TYPES.map((t) => (
                  <SelectItem key={t} value={t}>
                    {TYPE_TEXT[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <label className="flex flex-col gap-1 text-sm">
            Minutes
            <Input
              type="number"
              min={10}
              max={480}
              step={5}
              value={value.durationMinutes ?? 45}
              onChange={(e) => onChange({ ...value, durationMinutes: Number(e.target.value) })}
            />
          </label>
        </div>

        {value.focusAreas.map((a, i) => (
          <fieldset key={i} className="flex flex-col gap-3 rounded-lg bg-muted p-4">
            <legend className="sr-only">Focus area {i + 1}</legend>
            <div className="flex items-end gap-2">
              <label className="flex flex-1 flex-col gap-1 text-sm">
                Focus area {i + 1}
                <Input
                  value={a.name}
                  maxLength={120}
                  placeholder="For example: System design"
                  onChange={(e) => {
                    const others = value.focusAreas.filter((_, j) => j !== i).map((x) => x.key);
                    setArea(i, {
                      ...a,
                      name: e.target.value,
                      key: keyFromName(e.target.value, others),
                    });
                  }}
                />
              </label>
              {value.focusAreas.length > 1 ? (
                <Button
                  variant="ghost"
                  onClick={() =>
                    onChange({ ...value, focusAreas: value.focusAreas.filter((_, j) => j !== i) })
                  }
                >
                  Remove
                </Button>
              ) : null}
            </div>
            <label className="flex flex-col gap-1 text-sm">
              Questions, one per line
              <Textarea
                value={a.questions.join('\n')}
                onChange={(e) => setArea(i, { ...a, questions: e.target.value.split('\n') })}
              />
            </label>
            <div className="grid gap-2 sm:grid-cols-2">
              {RUBRIC_LEVELS.map((level) => (
                <label key={level} className="flex flex-col gap-1 text-sm">
                  What a {level} looks like
                  <Input
                    value={a.rubric[level]}
                    maxLength={500}
                    onChange={(e) =>
                      setArea(i, { ...a, rubric: { ...a.rubric, [level]: e.target.value } })
                    }
                  />
                </label>
              ))}
            </div>
          </fieldset>
        ))}

        <div className="flex flex-wrap justify-between gap-2">
          <Button
            variant="outline"
            disabled={value.focusAreas.length >= MAX_AREAS}
            onClick={() =>
              onChange({
                ...value,
                focusAreas: [...value.focusAreas, emptyArea(value.focusAreas.map((x) => x.key))],
              })
            }
          >
            Add focus area
          </Button>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
            <Button disabled={saving} onClick={onSave}>
              Save round
            </Button>
          </div>
        </div>
      </section>
    </Card>
  );
}
