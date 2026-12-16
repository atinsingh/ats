import { notFound } from 'next/navigation';

import { RecruiterShell } from '../../../../../components/RecruiterShell';
import { HireBoard } from '../../../../../components/agents/HireBoard';
import { AI_EMPLOYEES } from '../../../../../lib/agents/employees';

export const dynamic = 'force-dynamic';

export default async function HirePage({ params }: { params: Promise<{ employee: string }> }) {
  const { employee: id } = await params;
  const employee = AI_EMPLOYEES.find((e) => e.id === id);
  if (!employee) notFound();

  // No playbook store, vault count or calendar status API is wired here yet (IATS-255 is the
  // setup flow first), so the context is representative and labelled on the page.
  return (
    <RecruiterShell hideNewJob title={`Set up your ${employee.name}`} subtitle={employee.role}>
      <HireBoard
        employee={employee}
        context={{ calendarConnected: false, vaultSize: 48_210 }}
        representative
      />
    </RecruiterShell>
  );
}
