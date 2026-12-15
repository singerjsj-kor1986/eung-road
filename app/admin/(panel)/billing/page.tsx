import { redirect } from 'next/navigation';
import BillingDesk from '@/components/admin/BillingDesk';
import { resolveAdminActor } from '@/lib/admin/http';

export const dynamic = 'force-dynamic';

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; q?: string; status?: string; late?: string; page?: string; view?: string; job?: string }>;
}) {
  const auth = await resolveAdminActor();
  if (!auth.actor) redirect('/admin/login');
  if (auth.actor.role === 'employee') redirect('/admin');
  const params = await searchParams;
  const page = Number(params.page ?? '1');
  return (
    <BillingDesk
      from={params.from ?? ''}
      to={params.to ?? ''}
      query={params.q ?? ''}
      status={params.status ?? 'open'}
      late={params.late === '1'}
      page={Number.isInteger(page) && page > 0 ? page : 1}
      view={params.view ?? ''}
      jobId={params.job ?? ''}
      canDelete={auth.actor.role === 'owner'}
    />
  );
}
