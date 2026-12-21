'use client';

import { useId, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { JobocateHttpError, createJobocateClient } from '@jobocate/api-sdk';
import {
  Alert,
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

import { toCents } from '../../../../lib/jobs/money';

const NONE = 'none';

type Status = { kind: 'idle' } | { kind: 'saving' } | { kind: 'error'; message: string };

export function NewJobForm({
  apiBase,
  tenantId,
  clients,
}: {
  apiBase: string;
  tenantId: string;
  clients: { id: string; name: string }[];
}) {
  const router = useRouter();
  const client = useMemo(
    () => createJobocateClient({ baseUrl: apiBase, getTenantId: () => tenantId }),
    [apiBase, tenantId],
  );

  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [shouldPublish, setShouldPublish] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setStatus({ kind: 'saving' });
    try {
      const created = await client.jobs.create({
        title: required(data, 'title'),
        department: stringOrUndef(data, 'department'),
        description: stringOrUndef(data, 'description'),
        responsibilities: stringOrUndef(data, 'responsibilities'),
        qualifications: stringOrUndef(data, 'qualifications'),
        employmentType: stringOrUndef(data, 'employmentType'),
        remotePolicy: stringOrUndef(data, 'remotePolicy'),
        location: stringOrUndef(data, 'location'),
        locationCity: stringOrUndef(data, 'locationCity'),
        locationRegion: stringOrUndef(data, 'locationRegion'),
        locationCountry: stringOrUndef(data, 'locationCountry'),
        currencyCode: stringOrUndef(data, 'currencyCode'),
        salaryMinCents: toCents(stringOrUndef(data, 'salaryMin')),
        salaryMaxCents: toCents(stringOrUndef(data, 'salaryMax')),
        organizationId: stringOrUndef(data, 'organizationId'),
        experienceMinYears: numberOrUndef(data, 'experienceMinYears'),
        experienceMaxYears: numberOrUndef(data, 'experienceMaxYears'),
        skills: stringListOrUndef(data, 'skills'),
      });

      if (shouldPublish) {
        try {
          await client.jobs.publish(created.id);
        } catch {
          router.push(`/recruiter/jobs/${created.id}?publishError=1`);
          return;
        }
      }
      router.push(`/recruiter/jobs/${created.id}`);
    } catch (e) {
      setStatus({
        kind: 'error',
        message: e instanceof JobocateHttpError ? e.body || e.message : (e as Error).message,
      });
    } finally {
      setShouldPublish(false);
    }
  }

  return (
    <Card asChild>
      <form className="space-y-6 p-6" onSubmit={onSubmit}>
        <Field label="Title" name="title" required placeholder="Senior Backend Engineer" />
        {clients.length ? (
          <SelectField
            label="Client"
            name="organizationId"
            options={clients.map((c) => [c.id, c.name])}
          />
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Department" name="department" placeholder="Engineering" />
          <Field label="Currency" name="currencyCode" placeholder="USD" maxLength={3} />
        </div>

        <TextareaField
          label="Description"
          name="description"
          rows={6}
          placeholder="What the role does, who it's for..."
        />
        <TextareaField label="Responsibilities" name="responsibilities" rows={4} />
        <TextareaField label="Qualifications" name="qualifications" rows={4} />

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <SelectField
            label="Employment type"
            name="employmentType"
            options={[
              ['FULL_TIME', 'Full time'],
              ['PART_TIME', 'Part time'],
              ['CONTRACT', 'Contract'],
              ['INTERNSHIP', 'Internship'],
              ['TEMPORARY', 'Temporary'],
            ]}
          />
          <SelectField
            label="Remote policy"
            name="remotePolicy"
            options={[
              ['REMOTE_FIRST', 'Remote first'],
              ['REMOTE', 'Remote'],
              ['HYBRID', 'Hybrid'],
              ['ONSITE', 'Onsite'],
            ]}
          />
          <Field label="Min experience (years)" name="experienceMinYears" inputMode="numeric" />
          <Field label="Max experience (years)" name="experienceMaxYears" inputMode="numeric" />
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Location (display)" name="location" placeholder="Remote (US)" />
          <Field label="City" name="locationCity" />
          <Field label="Region" name="locationRegion" />
          <Field label="Country" name="locationCountry" placeholder="US" maxLength={2} />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Lowest salary a year"
            name="salaryMin"
            inputMode="decimal"
            placeholder="90,000"
          />
          <Field
            label="Highest salary a year"
            name="salaryMax"
            inputMode="decimal"
            placeholder="120,000"
          />
        </div>

        <Field label="Skills (comma separated)" name="skills" placeholder="java,spring,postgres" />

        {status.kind === 'error' ? <Alert variant="destructive">{status.message}</Alert> : null}

        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            disabled={status.kind === 'saving'}
            onClick={() => setShouldPublish(false)}
          >
            {status.kind === 'saving' && !shouldPublish ? 'Saving…' : 'Save draft'}
          </Button>
          <Button
            type="submit"
            variant="outline"
            disabled={status.kind === 'saving'}
            onClick={() => setShouldPublish(true)}
            className="border-success/40 bg-success-soft text-success hover:bg-success-soft/80"
          >
            {status.kind === 'saving' && shouldPublish ? 'Publishing…' : 'Save and publish'}
          </Button>
        </div>
      </form>
    </Card>
  );
}

function required(data: FormData, name: string): string {
  const v = (data.get(name) ?? '').toString().trim();
  if (!v) throw new Error(`${name} is required`);
  return v;
}

function stringOrUndef(data: FormData, name: string): string | undefined {
  const v = (data.get(name) ?? '').toString().trim();
  return v || undefined;
}

function numberOrUndef(data: FormData, name: string): number | undefined {
  const raw = (data.get(name) ?? '').toString().trim();
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

function stringListOrUndef(data: FormData, name: string): string[] | undefined {
  const v = (data.get(name) ?? '').toString().trim();
  if (!v) return undefined;
  const list = v
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length ? list : undefined;
}

function Field({
  label,
  name,
  required: req,
  placeholder,
  inputMode,
  maxLength,
}: {
  label: string;
  name: string;
  required?: boolean;
  placeholder?: string;
  inputMode?: 'numeric' | 'decimal' | 'text';
  maxLength?: number;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>
        {label}
        {req ? <span className="text-danger"> *</span> : null}
      </Label>
      <Input
        id={id}
        name={name}
        required={req}
        placeholder={placeholder}
        inputMode={inputMode}
        maxLength={maxLength}
      />
    </div>
  );
}

function TextareaField({
  label,
  name,
  rows,
  placeholder,
}: {
  label: string;
  name: string;
  rows?: number;
  placeholder?: string;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Textarea id={id} name={name} rows={rows ?? 4} placeholder={placeholder} />
    </div>
  );
}

function SelectField({
  label,
  name,
  options,
}: {
  label: string;
  name: string;
  options: [string, string][];
}) {
  const id = useId();
  const [value, setValue] = useState('');
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {/* Radix Select items cannot hold '', so "not chosen" is a sentinel; the form posts ''. */}
      <input type="hidden" name={name} value={value} />
      <Select value={value} onValueChange={(v) => setValue(v === NONE ? '' : v)}>
        <SelectTrigger id={id}>
          <SelectValue placeholder="Select…" />
        </SelectTrigger>
        <SelectContent>
          {value ? <SelectItem value={NONE}>Not set</SelectItem> : null}
          {options.map(([v, l]) => (
            <SelectItem key={`${name}-${v}`} value={v}>
              {l}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
