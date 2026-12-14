import { NextResponse } from 'next/server';
import { changeOwnDailyPassword, DailyStoreError } from '@/lib/admin/dailyStore';
import { adminError, requireDaily } from '@/lib/admin/http';
import { clearAdminSession } from '@/lib/admin/session';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await requireDaily(request);
  if (auth.error) return auth.error;
  const body = (await request.json().catch(() => null)) as {
    currentPassword?: string;
    newPassword?: string;
    confirmPassword?: string;
  } | null;
  try {
    await changeOwnDailyPassword(
      auth.actor.staffId,
      body?.currentPassword ?? '',
      body?.newPassword ?? '',
      body?.confirmPassword ?? '',
    );
    await clearAdminSession();
    return NextResponse.json({ ok: true, relogin: true });
  } catch (error) {
    if (error instanceof DailyStoreError) return adminError(error.message, error.status);
    return adminError('비밀번호를 바꾸지 못했습니다.', 500);
  }
}
