import { NextResponse } from 'next/server';
import { DailyStoreError, revealAccountNumber } from '@/lib/admin/dailyStore';
import { adminError, requireManager } from '@/lib/admin/http';
import { authenticateDatabaseOwner, getOwnerState } from '@/lib/admin/ownerAccount';
import { matchesEnvPassword } from '@/lib/admin/session';
import { passwordMatchesStaff } from '@/lib/admin/staffStore';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await requireManager(request);
  if (auth.error) return auth.error;
  const body = (await request.json().catch(() => null)) as { workerId?: string; password?: string; purpose?: string } | null;
  const password = body?.password ?? '';
  try {
    if (auth.actor.role === 'owner') {
      const owner = await getOwnerState();
      if (owner.migrated) {
        const result = await authenticateDatabaseOwner(auth.actor.accountId ?? '', password);
        if (!result.matchedId || !result.ok) return adminError('비밀번호가 올바르지 않습니다.', 401);
      } else if (!matchesEnvPassword(password)) {
        return adminError('비밀번호가 올바르지 않습니다.', 401);
      }
    } else if (!auth.actor.staffId || !await passwordMatchesStaff(auth.actor.staffId, password)) {
      return adminError('비밀번호가 올바르지 않습니다.', 401);
    }
    const accountNumber = await revealAccountNumber(String(body?.workerId ?? ''), auth.actor, String(body?.purpose ?? ''));
    return NextResponse.json({ ok: true, accountNumber });
  } catch (error) {
    if (error instanceof DailyStoreError) return adminError(error.message, error.status);
    return adminError('계좌번호를 읽지 못했습니다.', 500);
  }
}
