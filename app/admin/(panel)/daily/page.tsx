import { redirect } from 'next/navigation';
import DailyDesk from '@/components/admin/DailyDesk';
import { resolveAdminActor } from '@/lib/admin/http';

export const dynamic = 'force-dynamic';

export default async function DailyAdminPage() {
  const auth = await resolveAdminActor();
  if (!auth.actor) redirect('/admin/login');
  if (auth.actor.role !== 'owner' && auth.actor.role !== 'bookkeeper') redirect('/admin');
  return <DailyDesk />;
}
