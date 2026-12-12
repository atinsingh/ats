'use client';

import { useState } from 'react';
import { interviewFailureMessage } from '../../lib/interviews/platform';

/**
 * Calls application-service from the interview screens with the demo identity headers, keeping
 * one busy key and one message at a time. In production the session supplies identity.
 */
export function useInterviewApi(baseUrl: string, tenantId: string, userId: string) {
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');

  async function call<T>(key: string, path: string, init: RequestInit = {}): Promise<T | null> {
    setBusy(key);
    setProblem('');
    setNotice('');
    try {
      const res = await fetch(`${baseUrl}${path}`, {
        ...init,
        headers: {
          'X-Jobocate-Tenant-Id': tenantId,
          'X-Jobocate-User-Id': userId,
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        },
      });
      if (!res.ok) {
        let message: string | null = null;
        try {
          message = ((await res.json()) as { error?: { message?: string } }).error?.message ?? null;
        } catch {
          // no body
        }
        setProblem(interviewFailureMessage(res.status, message));
        return null;
      }
      const text = await res.text();
      return (text ? JSON.parse(text) : ({} as T)) as T;
    } catch {
      setProblem(interviewFailureMessage(0));
      return null;
    } finally {
      setBusy('');
    }
  }

  return { busy, problem, notice, setProblem, setNotice, call };
}

export function Messages({ problem, notice }: { problem: string; notice: string }) {
  return (
    <div aria-live="polite" className="flex flex-col gap-2">
      {problem ? (
        <p role="alert" className="rounded-lg bg-danger-soft px-4 py-3 text-sm text-danger">
          {problem}
        </p>
      ) : null}
      {notice ? (
        <p className="rounded-lg bg-success-soft px-4 py-3 text-sm text-success">{notice}</p>
      ) : null}
    </div>
  );
}

export const field =
  'h-control w-full rounded-lg bg-card px-3 text-sm shadow-card outline-none focus-visible:ring-2 focus-visible:ring-ring';
export const area =
  'min-h-[72px] w-full rounded-lg bg-card px-3 py-2 text-sm shadow-card outline-none focus-visible:ring-2 focus-visible:ring-ring';
export const card = 'flex flex-col gap-4 rounded-xl bg-card p-5 shadow-card sm:p-6';
