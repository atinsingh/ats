'use client';

import { useMemo, useState } from 'react';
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
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@jobocate/ui';
import {
  IMPORT_FIELDS,
  guessMapping,
  parseCsv,
  toPeople,
  type ColumnMapping,
  type ImportField,
  type ImportPerson,
  type SkippedRow,
} from '../../lib/import/import';

/** Radix Select items cannot use '' as a value, so skipping a column has its own. */
const SKIP = 'skip';

type Outcome =
  | { line: number; name: string; kind: 'new' | 'matched'; resume: 'kept' | 'already' | 'none' }
  | { line: number; name: string; kind: 'failed'; reason: string };

type Stage = 'choose' | 'match' | 'importing' | 'done';

/**
 * Archive import in three steps: choose the CSV and resume files, check the column matching,
 * then import row by row. Each row is one call, so one bad row never stops the rest.
 */
export function ImportWizard({
  candidateServiceUrl,
  tenantId,
  userId,
}: {
  candidateServiceUrl: string | null;
  tenantId: string;
  userId: string;
}) {
  const [stage, setStage] = useState<Stage>('choose');
  const [csvName, setCsvName] = useState('');
  const [table, setTable] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<ColumnMapping>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [problem, setProblem] = useState('');
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);

  const headers = table[0] ?? [];
  const fileNames = useMemo(() => files.map(pathOf), [files]);
  const { people, skipped } = useMemo(
    () =>
      table.length > 1 ? toPeople(table.slice(1), mapping, fileNames) : { people: [], skipped: [] },
    [table, mapping, fileNames],
  );
  const hasEmail = mapping.includes('email');
  const hasName =
    mapping.includes('fullName') || mapping.includes('firstName') || mapping.includes('lastName');

  async function chooseCsv(file: File | undefined) {
    setProblem('');
    if (!file) return;
    if (/\.xlsx?$/i.test(file.name)) {
      setProblem(
        'Excel files are not read yet. In Excel, choose File, Save As, CSV, then pick that file.',
      );
      return;
    }
    const rows = parseCsv(await file.text());
    if (rows.length < 2) {
      setProblem('That file has no rows under the header.');
      return;
    }
    setCsvName(file.name);
    setTable(rows);
    setMapping(guessMapping(rows[0]));
  }

  async function run() {
    if (!candidateServiceUrl) return;
    setStage('importing');
    setOutcomes([]);
    const batch = `import-${new Date().toISOString().slice(0, 10)}-${csvName}`.slice(0, 128);
    const byPath = new Map(files.map((f) => [pathOf(f), f]));
    for (const person of people) {
      const outcome = await importOne(candidateServiceUrl, tenantId, userId, person, batch, byPath);
      setOutcomes((prev) => [...prev, outcome]);
    }
    setStage('done');
  }

  if (!candidateServiceUrl) {
    return (
      <p role="note" className="rounded-lg bg-info-soft px-4 py-3 text-sm text-info">
        Import needs candidate-service. Set NEXT_PUBLIC_CANDIDATE_SERVICE_URL to turn it on.
      </p>
    );
  }

  if (stage === 'importing' || stage === 'done') {
    return (
      <Results
        total={people.length}
        outcomes={outcomes}
        skipped={skipped}
        done={stage === 'done'}
      />
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <Card asChild>
        <section className="flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="import-choose">
          <h2 id="import-choose" className="font-display text-[22px] leading-7">
            1. Choose your files
          </h2>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-semibold">Spreadsheet (CSV)</span>
            <span className="text-caption text-muted-foreground">
              Any ATS export or spreadsheet with one person per row. Email is required to match
              people.
            </span>
            <Input
              type="file"
              accept=".csv,text/csv,.xlsx,.xls"
              onChange={(e) => void chooseCsv(e.target.files?.[0])}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-semibold">Resume files (optional)</span>
            <span className="text-caption text-muted-foreground">
              PDF or Word, up to 10 MB each. Matched to rows by a resume file column, or by the
              email or full name in the file name.
            </span>
            <Input
              type="file"
              multiple
              accept=".pdf,.doc,.docx"
              onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
            />
          </label>
          {problem ? (
            <p role="alert" className="text-sm text-danger">
              {problem}
            </p>
          ) : null}
        </section>
      </Card>

      {headers.length > 0 ? (
        <Card asChild>
          <section className="flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="import-match">
            <h2 id="import-match" className="font-display text-[22px] leading-7">
              2. Check the columns
            </h2>
            <p className="text-sm text-muted-foreground">
              We guessed what each column holds in {csvName}. Change any that are wrong, or skip
              columns you don&apos;t need.
            </p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {headers.map((h, i) => (
                <div key={`${h}-${i}`} className="flex min-w-0 flex-col gap-1 text-sm">
                  <Label
                    htmlFor={`import-column-${i}`}
                    className="truncate font-semibold"
                    title={h}
                  >
                    {h || `Column ${i + 1}`}
                  </Label>
                  <Select
                    value={mapping[i] ?? SKIP}
                    onValueChange={(v) => {
                      const next = [...mapping];
                      const value = v === SKIP ? null : (v as ImportField);
                      // A field belongs to one column: picking it here clears it elsewhere.
                      if (value)
                        next.forEach((m, j) => {
                          if (m === value) next[j] = null;
                        });
                      next[i] = value;
                      setMapping(next);
                    }}
                  >
                    <SelectTrigger id={`import-column-${i}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={SKIP}>Skip this column</SelectItem>
                      {IMPORT_FIELDS.map((f) => (
                        <SelectItem key={f.key} value={f.key}>
                          {f.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
            </div>

            <Preview people={people.slice(0, 5)} />

            <p className="text-sm" role="status">
              {people.length} {people.length === 1 ? 'person' : 'people'} ready
              {files.length > 0
                ? `, ${people.filter((p) => p.resumeFile).length} with a resume`
                : ''}
              {skipped.length > 0
                ? `. ${skipped.length} ${skipped.length === 1 ? 'row' : 'rows'} will be skipped (shown after import).`
                : '.'}
            </p>
            {!hasEmail || !hasName ? (
              <p className="text-sm text-danger">
                Choose which column holds the email and which holds the name.
              </p>
            ) : null}
            <div>
              <Button
                className="min-h-target"
                disabled={!hasEmail || !hasName || people.length === 0}
                onClick={() => void run()}
              >
                Import {people.length} {people.length === 1 ? 'person' : 'people'}
              </Button>
            </div>
          </section>
        </Card>
      ) : null}
    </div>
  );
}

function Preview({ people }: { people: ImportPerson[] }) {
  if (people.length === 0) return null;
  return (
    <div className="overflow-x-auto">
      <Table className="min-w-[560px] text-left">
        <TableCaption className="sr-only">First rows as they will be imported</TableCaption>
        <TableHeader className="text-caption text-muted-foreground">
          <TableRow>
            <TableHead className="py-2 pr-3 font-semibold">Row</TableHead>
            <TableHead className="py-2 pr-3 font-semibold">Name</TableHead>
            <TableHead className="py-2 pr-3 font-semibold">Email</TableHead>
            <TableHead className="py-2 pr-3 font-semibold">Title</TableHead>
            <TableHead className="py-2 pr-3 font-semibold">Location</TableHead>
            <TableHead className="py-2 font-semibold">Resume</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {people.map((p) => (
            <TableRow key={p.line} className="border-t border-border">
              <TableCell className="py-2 pr-3 tabular-nums">{p.line}</TableCell>
              <TableCell className="py-2 pr-3">{p.fullName}</TableCell>
              <TableCell className="py-2 pr-3">{p.email}</TableCell>
              <TableCell className="py-2 pr-3">{p.headline || '–'}</TableCell>
              <TableCell className="py-2 pr-3">
                {[p.city, p.region, p.country].filter(Boolean).join(', ') || '–'}
              </TableCell>
              <TableCell className="py-2">{p.resumeFile ? baseName(p.resumeFile) : '–'}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function Results({
  total,
  outcomes,
  skipped,
  done,
}: {
  total: number;
  outcomes: Outcome[];
  skipped: SkippedRow[];
  done: boolean;
}) {
  const count = (pred: (o: Outcome) => boolean) => outcomes.filter(pred).length;
  const failed = outcomes.filter(
    (o): o is Extract<Outcome, { kind: 'failed' }> => o.kind === 'failed',
  );
  return (
    <Card asChild>
      <section className="flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="import-results">
        <h2 id="import-results" className="font-display text-[22px] leading-7">
          {done ? 'Import finished' : `Importing ${outcomes.length} of ${total}…`}
        </h2>
        <div className="h-2 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
          <div
            className="h-full bg-primary transition-all"
            style={{ width: `${total ? (outcomes.length / total) * 100 : 100}%` }}
          />
        </div>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4" role="status">
          <Stat label="New people" value={count((o) => o.kind === 'new')} />
          <Stat label="Already in your database" value={count((o) => o.kind === 'matched')} />
          <Stat
            label="Resumes kept"
            value={count((o) => o.kind !== 'failed' && o.resume === 'kept')}
          />
          <Stat label="Could not import" value={failed.length + (done ? skipped.length : 0)} />
        </dl>
        {done && (failed.length > 0 || skipped.length > 0) ? (
          <div className="flex flex-col gap-2 text-sm">
            <h3 className="font-semibold">Rows to check</h3>
            <ul className="flex flex-col gap-1">
              {[
                ...skipped.map((s) => ({ line: s.line, text: s.reason })),
                ...failed.map((f) => ({ line: f.line, text: `${f.name}: ${f.reason}` })),
              ]
                .sort((a, b) => a.line - b.line)
                .map((r) => (
                  <li key={`${r.line}-${r.text}`}>
                    <span className="tabular-nums text-muted-foreground">Row {r.line}</span>{' '}
                    {r.text}
                  </li>
                ))}
            </ul>
          </div>
        ) : null}
        {done ? (
          <p className="text-sm text-muted-foreground">
            Resumes are being read in the background. Existing details were never overwritten; only
            empty fields were filled.
          </p>
        ) : null}
      </section>
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg bg-muted px-3 py-2">
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className="font-display text-[22px] tabular-nums">{value}</dd>
    </div>
  );
}

async function importOne(
  baseUrl: string,
  tenantId: string,
  userId: string,
  person: ImportPerson,
  batch: string,
  files: Map<string, File>,
): Promise<Outcome> {
  const body = new FormData();
  body.set('fullName', person.fullName);
  body.set('email', person.email);
  for (const key of ['phone', 'headline', 'city', 'region', 'country'] as const) {
    if (person[key]) body.set(key, person[key]);
  }
  body.set('batch', batch);
  const file = person.resumeFile ? files.get(person.resumeFile) : undefined;
  if (file) body.set('resume', file, file.name);
  try {
    const res = await fetch(`${baseUrl}/api/v1/imports/candidates`, {
      method: 'POST',
      headers: { 'X-Jobocate-Tenant-Id': tenantId, 'X-Jobocate-User-Id': userId },
      body,
    });
    if (!res.ok)
      return {
        line: person.line,
        name: person.fullName,
        kind: 'failed',
        reason: failureReason(res.status),
      };
    const r = (await res.json()) as {
      profileCreated: boolean;
      resumeId: string | null;
      resumeAlreadyKept: boolean;
    };
    return {
      line: person.line,
      name: person.fullName,
      kind: r.profileCreated ? 'new' : 'matched',
      resume: !r.resumeId ? 'none' : r.resumeAlreadyKept ? 'already' : 'kept',
    };
  } catch {
    return {
      line: person.line,
      name: person.fullName,
      kind: 'failed',
      reason: 'could not reach the server',
    };
  }
}

function failureReason(status: number): string {
  if (status === 415) return 'the resume is not a real PDF or Word file';
  if (status === 413) return 'the resume is over 10 MB';
  if (status === 422 || status === 400) return 'the email or name was not accepted';
  if (status === 401 || status === 403) return 'you are not allowed to import';
  return `the server refused it (${status})`;
}

/** The file's path inside a chosen folder, or its name. */
function pathOf(f: File): string {
  return (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
}

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}
