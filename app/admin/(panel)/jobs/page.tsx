import FieldManager from '@/components/admin/FieldManager';

export default async function AdminJobsPage({ searchParams }: { searchParams: Promise<{ edit?: string; return?: string }> }) {
  const params = await searchParams;
  return <FieldManager mode="jobs" editId={params.edit ?? ''} returnTo={params.return ?? ''} />;
}
