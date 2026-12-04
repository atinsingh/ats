import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

// IATS-246: candidates apply through the apply link, which records consent and the AI notice and
// lets the server work out who they are. The old signed-in form here sent no candidate and was
// refused by the application service, so this page now forwards to the apply link.
export default async function ApplyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/apply/${encodeURIComponent(id)}`);
}
