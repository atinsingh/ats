'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  toast,
} from '@jobocate/ui';

import type { PickableJob } from '../../lib/jobs/pick';
import { bulkAddText, type Person } from '../../lib/candidates/workbench';
import { addOutcome, type AddOutcome } from '../../lib/vault/add-to-job';
import { JobPicker } from '../jobs/JobPicker';

/** How many adds run at once. */
const LANES = 4;

/** A person picks the job and confirms; each add is its own request, and the result says what happened. */
export function AddToJobDialog({
  people,
  jobs,
  initialJob = null,
  base,
  jobBase,
  onClose,
  onDone,
}: {
  people: Person[];
  /** The newest open jobs; the picker searches the rest. */
  jobs: PickableJob[];
  /** Already chosen, when the recruiter was searching for one job. */
  initialJob?: PickableJob | null;
  /** Same-origin addresses of application-service and job-service. */
  base: string;
  jobBase: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const router = useRouter();
  const [job, setJob] = useState(initialJob);
  const [busy, setBusy] = useState(false);
  const who = people.length === 1 ? people[0]!.fullName : `${people.length} people`;

  async function add() {
    if (!job) return;
    setBusy(true);
    const kinds: AddOutcome['kind'][] = [];
    const queue = [...people];
    await Promise.all(
      Array.from({ length: LANES }, async () => {
        for (let p = queue.shift(); p; p = queue.shift()) {
          try {
            const res = await fetch(`${base}/api/v1/applications`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                jobId: job.id,
                candidateProfileId: p.id,
                source: 'IMPORT',
              }),
            });
            kinds.push(addOutcome(res.status, await res.text()).kind);
          } catch {
            kinds.push('failed');
          }
        }
      }),
    );
    const text = bulkAddText(job.title, kinds);
    if (kinds.includes('failed')) toast.error(text);
    else
      toast.success(text, {
        action: {
          label: 'Open the job',
          onClick: () => router.push(`/recruiter/jobs/${job.id}/applications`),
        },
      });
    setBusy(false);
    if (kinds.includes('failed')) onClose();
    else onDone();
    router.refresh();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        className="overflow-visible"
        onEscapeKeyDown={(e) => {
          // The first Escape closes an open job list, not the dialog.
          if ((e.target as HTMLElement).getAttribute('aria-expanded') === 'true')
            e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>Add {who} to a job</DialogTitle>
          <DialogDescription>
            They start at Applied. Your team is told; the candidate is not contacted.
          </DialogDescription>
        </DialogHeader>
        {jobs.length ? (
          <div className="flex flex-col gap-1">
            <Label htmlFor="add-job">Open job</Label>
            <JobPicker id="add-job" recent={jobs} value={job} onPick={setJob} base={jobBase} />
          </div>
        ) : (
          <p className="text-sm">There are no open jobs to add them to.</p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={add} disabled={!job || busy}>
            {busy ? 'Adding…' : `Add ${who}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
