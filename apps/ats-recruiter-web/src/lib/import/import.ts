/**
 * Archive import rules: read a CSV export, guess which column is which, and turn rows into the
 * people to import, each with its resume file when one matches. No imports, so node --test can
 * load it directly.
 */

/** Reads CSV text (RFC 4180: quoted fields, doubled quotes, commas and line breaks inside quotes). */
export function parseCsv(text: string): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const delimiter = detectDelimiter(src);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === delimiter) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += c;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((v) => v.trim() !== ''));
}

/** Comma, unless the header line clearly uses semicolons or tabs (common in European Excel). */
function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const counts: Array<[string, number]> = [',', ';', '\t'].map((d) => [d, firstLine.split(d).length - 1]);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ',';
}

export const IMPORT_FIELDS = [
  { key: 'fullName', label: 'Full name' },
  { key: 'firstName', label: 'First name' },
  { key: 'lastName', label: 'Last name' },
  { key: 'email', label: 'Email' },
  { key: 'phone', label: 'Phone' },
  { key: 'headline', label: 'Title or headline' },
  { key: 'city', label: 'City' },
  { key: 'region', label: 'Province or state' },
  { key: 'country', label: 'Country' },
  { key: 'resumeFile', label: 'Resume file name' },
] as const;

export type ImportField = (typeof IMPORT_FIELDS)[number]['key'];

/** For each column, the field it holds, or null to skip it. */
export type ColumnMapping = Array<ImportField | null>;

const GUESSES: Array<[ImportField, RegExp]> = [
  ['firstName', /^(first|given|fore)[ _-]?name$|^first$/],
  ['lastName', /^(last|family|sur)[ _-]?name$|^surname$|^last$/],
  ['fullName', /^(full[ _-]?)?name$|^candidate[ _-]?name$|^(candidate|contact)$/],
  ['email', /e-?mail/],
  ['phone', /phone|mobile|cell|tel/],
  ['headline', /headline|title|position|role|occupation/],
  ['city', /^city$|town|^location$/],
  ['region', /province|state|region/],
  ['country', /country/],
  ['resumeFile', /resume|cv|attachment|file/],
];

/** Guesses each column from its header. A field is given to its first matching column only. */
export function guessMapping(headers: readonly string[]): ColumnMapping {
  const used = new Set<ImportField>();
  return headers.map((h) => {
    const key = h.trim().toLowerCase();
    for (const [field, re] of GUESSES) {
      if (!used.has(field) && re.test(key)) {
        used.add(field);
        return field;
      }
    }
    return null;
  });
}

export type ImportPerson = {
  /** 1-based line in the spreadsheet, counting the header, so recruiters can find the row. */
  line: number;
  fullName: string;
  email: string;
  phone: string;
  headline: string;
  city: string;
  region: string;
  country: string;
  /** Name of the matched resume file, if any. */
  resumeFile: string | null;
};

export type SkippedRow = { line: number; reason: string };

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * Turns data rows (header removed) into people. Rows without a usable email or name are skipped
 * with a reason, because the vault matches people by email.
 */
export function toPeople(
  rows: readonly string[][],
  mapping: ColumnMapping,
  fileNames: readonly string[],
): { people: ImportPerson[]; skipped: SkippedRow[] } {
  const people: ImportPerson[] = [];
  const skipped: SkippedRow[] = [];
  const get = (row: readonly string[], field: ImportField) => {
    const i = mapping.indexOf(field);
    return i >= 0 ? (row[i] ?? '').trim() : '';
  };
  rows.forEach((row, index) => {
    const line = index + 2;
    const email = get(row, 'email').toLowerCase();
    const fullName =
      get(row, 'fullName') || [get(row, 'firstName'), get(row, 'lastName')].filter(Boolean).join(' ');
    if (!EMAIL_RE.test(email)) {
      skipped.push({ line, reason: email ? `"${email}" is not a valid email` : 'No email' });
      return;
    }
    if (!fullName) {
      skipped.push({ line, reason: 'No name' });
      return;
    }
    people.push({
      line,
      fullName,
      email,
      phone: get(row, 'phone'),
      headline: get(row, 'headline'),
      city: get(row, 'city'),
      region: get(row, 'region'),
      country: get(row, 'country'),
      resumeFile: matchResume(get(row, 'resumeFile'), email, fullName, fileNames),
    });
  });
  return { people, skipped };
}

const RESUME_EXT = /\.(pdf|docx?)$/i;

/**
 * The resume file for a row: the file named in the row's resume column, else the only file whose
 * name contains the email, else the only file whose name contains the person's full name.
 * Ambiguous matches are left out rather than guessed.
 */
export function matchResume(
  named: string,
  email: string,
  fullName: string,
  fileNames: readonly string[],
): string | null {
  const resumes = fileNames.filter((f) => RESUME_EXT.test(f));
  const base = (f: string) => f.split(/[\\/]/).pop() ?? f;
  if (named) {
    const want = base(named).toLowerCase();
    const hit = resumes.find((f) => base(f).toLowerCase() === want);
    if (hit) return hit;
  }
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9@.]+/g, '');
  const only = (needle: string) => {
    if (!needle) return null;
    const hits = resumes.filter((f) => norm(base(f)).includes(needle));
    return hits.length === 1 ? hits[0] : null;
  };
  return only(norm(email)) ?? (fullName.trim().includes(' ') ? only(norm(fullName)) : null);
}
