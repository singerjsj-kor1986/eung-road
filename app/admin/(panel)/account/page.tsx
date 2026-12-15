import { redirect } from 'next/navigation';
import AccountManager from '@/components/admin/AccountManager';
import InviteCodes from '@/components/admin/InviteCodes';
import StaffManager from '@/components/admin/StaffManager';
import { resolveAdminActor } from '@/lib/admin/http';

export const dynamic = 'force-dynamic';

export default async function AccountPage() {
  const auth = await resolveAdminActor();
  if (!auth.actor) redirect('/admin/login');
  if (auth.actor.role === 'employee') redirect('/admin/password');
  return (
    <div className="space-y-8">
      {auth.actor.role === 'owner' && <InviteCodes />}
      <StaffManager canManage={auth.actor.role === 'owner'} />
      <AccountManager role={auth.actor.role} accountId={auth.actor.accountId ?? ''} />
    </div>
  );
}
