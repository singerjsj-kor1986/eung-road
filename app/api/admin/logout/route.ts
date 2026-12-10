import { NextResponse } from 'next/server';
import { adminError } from '@/lib/admin/http';
import { assertSameOrigin, clearAdminSession } from '@/lib/admin/session';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
  } catch (error) {
    return adminError(error instanceof Error ? error.message : '허용되지 않은 요청입니다.', 403);
  }

  await clearAdminSession();
  return NextResponse.json({ ok: true });
}
