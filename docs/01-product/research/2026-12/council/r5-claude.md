## Verdict
AGREE (conditional on gate 0's off-thread capture result)

## Will it work score
7/10. The constraint makes Insyght own its data path, and the exact thread token removes matching guesswork. But behaviour change and off-thread replies are now the main risks, and they are only partly in our control.

## Blocking objections
None, provided gate 0 measures how many decisions arrive outside the thread. If that share is above about 15%, the queue's "no decision yet" list becomes unreliable without a mailbox connector. Mitigations that keep connectors optional:
(a) A per-agency forwarding address, e.g. decisions@<agency-domain> → Insyght, that recruiters forward stray replies to.
(b) A one-click "log decision" on the queue item, for phone calls and stray mail.
(c) The queue labels the item "no recorded decision" rather than "client silent", so we never claim silence we can't see.

## Non-blocking improvements
- Send from the agency's own domain via DKIM delegation, and default the reply-to to a subdomain of the agency's domain rather than insyght.app. That limits spam-filter suspicion.
- Put recruiter adoption, the share of submittals sent from Insyght, in the pilot as a guard metric.
