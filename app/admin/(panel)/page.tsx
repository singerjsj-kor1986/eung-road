import AdminScheduleCalendar from '@/components/admin/AdminScheduleCalendar';

export default async function AdminHomePage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const params = await searchParams;
  return <AdminScheduleCalendar initialMonth={params.month ?? ''} />;
}
