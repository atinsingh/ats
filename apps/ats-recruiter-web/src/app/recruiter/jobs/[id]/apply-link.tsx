'use client';

import { useState } from 'react';

/**
 * The job's public apply link, to paste into job boards, emails and social posts. Every resume
 * that arrives through it lands in the vault with consent recorded.
 */
export function ApplyLinkPanel({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="p-5">
      <h2 className="text-base font-semibold">Apply link</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Share this on job boards and in posts. Every resume sent through it is kept in your database
        with the candidate&apos;s consent.
      </p>
      <label htmlFor="apply-link" className="sr-only">
        Apply link
      </label>
      <input
        id="apply-link"
        readOnly
        value={url}
        onFocus={(e) => e.currentTarget.select()}
        className="mt-3 w-full rounded-md border border-border bg-muted px-3 py-2 text-xs text-foreground"
      />
      <div className="mt-3 flex items-center gap-3">
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(url);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
          className="rounded-full bg-primary px-4 py-1.5 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
        >
          Copy link
        </button>
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="text-sm text-foreground underline"
        >
          Open
        </a>
        <span role="status" className="text-sm text-muted-foreground">
          {copied ? 'Copied' : ''}
        </span>
      </div>
    </div>
  );
}
