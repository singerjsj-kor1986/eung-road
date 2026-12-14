import { redirect } from 'next/navigation';
import StaffManager from '@/components/admin/StaffManager';
import { resolveAdminActor } from '@/lib/admin/http';

export const dynamic = 'force-dynamic';

export default async function StaffPage() {
  const auth = await resolveAdminActor();
  if (!auth.actor || auth.actor.role !== 'owner') redirect('/admin');
  return <StaffManager />;
}
