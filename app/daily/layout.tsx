import { redirect } from 'next/navigation';
import { resolveAdminActor } from '@/lib/admin/http';

export const dynamic = 'force-dynamic';

export default async function DailyLayout({ children }: { children: React.ReactNode }) {
  const auth = await resolveAdminActor();
  if (auth.unavailable) {
    return (
      <main className="field-admin flex min-h-screen items-center justify-center bg-[#F4F6F8] px-6 text-center text-[#172B42]">
        <p className="max-w-sm text-sm leading-relaxed text-[#475569]">{auth.unavailable}</p>
      </main>
    );
  }
  if (!auth.actor) redirect('/admin/login');
  if (auth.actor.role !== 'daily') redirect('/admin');
  return <div className="field-admin min-h-screen bg-[#F4F6F8] text-[#172B42]">{children}</div>;
}
