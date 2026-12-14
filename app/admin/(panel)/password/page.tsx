import { redirect } from 'next/navigation';
import AccountManager from '@/components/admin/AccountManager';
import { resolveAdminActor } from '@/lib/admin/http';

export const dynamic = 'force-dynamic';

export default async function StaffPasswordPage() {
  const auth = await resolveAdminActor();
  if (!auth.actor) redirect('/admin/login');
  if (auth.actor.role === 'owner') redirect('/admin/account');
  return <AccountManager role="employee" accountId={auth.actor.accountId ?? ''} />;
}
