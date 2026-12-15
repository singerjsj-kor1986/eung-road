import JobLookup from '@/components/admin/JobLookup';
import { resolveAdminActor } from '@/lib/admin/http';

export default async function AdminLookupPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; filter?: string; q?: string; page?: string; month?: string; saved?: string; from?: string; to?: string }>;
}) {
  const params = await searchParams;
  const page = Number(params.page ?? '1');
  const auth = await resolveAdminActor();
  return (
    <JobLookup
      canDelete={auth.actor?.role === 'owner'}
      date={params.date ?? ''}
      filter={params.filter ?? (params.date ? 'date' : 'all')}
      query={params.q ?? ''}
      page={Number.isInteger(page) && page > 0 ? page : 1}
      month={params.month ?? ''}
      saved={params.saved === '1'}
      from={params.from ?? ''}
      to={params.to ?? ''}
    />
  );
}
