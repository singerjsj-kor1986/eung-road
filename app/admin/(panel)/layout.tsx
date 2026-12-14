import { redirect } from 'next/navigation';
import AdminShell from '@/components/admin/AdminShell';
import { resolveAdminActor } from '@/lib/admin/http';

export const dynamic = 'force-dynamic';

export default async function AdminPanelLayout({ children }: { children: React.ReactNode }) {
  const auth = await resolveAdminActor();
  if (auth.unavailable) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#0F172A] px-6 text-center text-white">
        <p className="max-w-sm text-sm leading-relaxed text-white/70">{auth.unavailable}</p>
      </main>
    );
  }
  if (!auth.actor) redirect('/admin/login');
  return (
    <AdminShell
      name={auth.actor.name}
      detail={auth.actor.role === 'owner' ? auth.actor.email ?? '' : auth.actor.accountId ?? ''}
      role={auth.actor.role}
    >
      {children}
    </AdminShell>
  );
}
