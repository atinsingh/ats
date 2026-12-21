import { redirect } from 'next/navigation';

/** The old job counters. Today shows the same orders with the people on them; old links still work. */
export default function DashboardPage() {
  redirect('/recruiter/today');
}
