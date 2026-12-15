import { redirect } from 'next/navigation';
import PersonnelDesk from '@/components/admin/PersonnelDesk';
import { resolveAdminActor } from '@/lib/admin/http';

export const dynamic = 'force-dynamic';

export default async function PersonnelPage() {
  const auth = await resolveAdminActor();
  if (!auth.actor) redirect('/admin/login');
  if (auth.actor.role !== 'owner' && auth.actor.role !== 'bookkeeper') redirect('/admin');
  return <PersonnelDesk />;
}
