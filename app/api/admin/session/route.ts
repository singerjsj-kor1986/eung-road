import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/http';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  return NextResponse.json({
    ok: true,
    role: auth.actor.role,
    name: auth.actor.name,
    detail: auth.actor.role === 'owner' ? auth.actor.email : auth.actor.accountId,
  });
}
