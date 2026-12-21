'use client';

import { useState } from 'react';
import { Button } from '@jobocate/ui';

import { mailLink } from '../lib/mail-link';

/** A private link, shown once, with the two ways to get it to someone. Nothing is sent from here. */
export function SendLink({
  url,
  subject,
  message,
  to,
}: {
  url: string;
  subject: string;
  message: string;
  to?: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <code className="break-all rounded-lg bg-muted p-3 text-caption">{url}</code>
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <a href={mailLink(subject, `${message}\n\n${url}`, to)}>Write the email</a>
        </Button>
        <Button
          variant="secondary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(url);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
        >
          {copied ? 'Copied' : 'Copy link'}
        </Button>
      </div>
      <p className="text-caption text-muted-foreground">
        The email opens in your own mail app, ready to check{to ? '' : ', address'} and send.
      </p>
    </div>
  );
}
