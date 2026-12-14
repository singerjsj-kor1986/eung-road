import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default function CompletedPage() {
  redirect('/admin/billing');
}
