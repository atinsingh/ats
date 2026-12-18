'use client';

/**
 * Browser calls for the review workspace. Everything goes through the same-origin proxy, which adds
 * the person's identity on the server; the browser never holds a token.
 */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(service: 'job' | 'application' | 'candidate', path: string, init?: { method?: string; body?: unknown; signal?: AbortSignal }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/svc/${service}${path}`, {
      method: init?.method ?? 'GET',
      headers: init?.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: init?.signal,
      cache: 'no-store',
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError(0, 'You appear to be offline. Nothing was saved; try again when the connection is back.');
  }
  const text = await res.text();
  if (!res.ok) {
    let message = `Request failed (${res.status}).`;
    try {
      const j = JSON.parse(text);
      message = j?.error?.message ?? j?.message ?? message;
    } catch {
      /* keep default */
    }
    if (res.status === 403) message = 'You do not have permission to do that here.';
    if (res.status === 404) message = 'This record is no longer available. It may have been removed or belongs to another firm.';
    throw new ApiError(res.status, message);
  }
  return (text ? JSON.parse(text) : null) as T;
}

export type ResumeText = {
  resumeId: string;
  fileName: string;
  mimeType: string;
  parserStatus: string;
  parserError: string | null;
  receivedAt: string;
  parsedAt: string | null;
  text: string | null;
  otherResumes: number;
};

export type Note = { id: string; authorUserId: string; body: string; visibility: 'TEAM' | 'PRIVATE'; createdAt: string };

export type Check = {
  id: string;
  requirementKey: string;
  requirementText: string;
  status: 'OPEN' | 'VERIFIED' | 'CLARIFY' | 'NOT_SHOWN';
  resumeId: string | null;
  evidenceQuote: string | null;
  evidenceStart: number | null;
  evidenceEnd: number | null;
  questionText: string | null;
  updatedByUserId: string | null;
  updatedAt: string;
  version: number;
};

export type TimelineEntry = { id: string; entryType: string; fromValue: string | null; toValue: string | null; summary: string | null; createdAt: string };
