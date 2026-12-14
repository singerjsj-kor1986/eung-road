import { NextResponse } from 'next/server';
import { listAccountEvents, recordAccountEvent } from '@/lib/admin/accountLog';
import { adminError, requireAdmin, requireOwner } from '@/lib/admin/http';
import { changeOwnerCredentials, getOwnerState, migrateOwnerAccount, OwnerAccountError, rotateOwnerRecoveryCode } from '@/lib/admin/ownerAccount';
import { clearAdminSession } from '@/lib/admin/session';
import { changeOwnStaffPassword, StaffStoreError } from '@/lib/admin/staffStore';

export const dynamic = 'force-dynamic';

function failure(error: unknown, fallback: string) {
  if (error instanceof OwnerAccountError || error instanceof StaffStoreError) return adminError(error.message, error.status);
  return adminError(error instanceof Error ? error.message : fallback, 400);
}

export async function GET(request: Request) {
  const auth = await requireOwner(request);
  if (auth.error) return auth.error;
  try {
    const owner = auth.actor.role === 'owner' ? await getOwnerState() : null;
    const events = auth.actor.role === 'owner' ? await listAccountEvents() : [];
    return NextResponse.json({
      ok: true,
      role: auth.actor.role,
      accountId: auth.actor.accountId || auth.actor.email || '',
      migrated: owner?.migrated ?? false,
      storageReady: owner?.storageReady ?? false,
      events,
    });
  } catch (error) {
    return failure(error, '계정 정보를 불러오지 못했습니다.');
  }
}

export async function POST(request: Request) {
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;
  try {
    const body = (await request.json()) as {
      action?: string;
      currentPassword?: string;
      accountId?: string;
      newPassword?: string;
      confirmPassword?: string;
    };
    const currentPassword = String(body.currentPassword ?? '');
    const accountId = String(body.accountId ?? '');
    const newPassword = String(body.newPassword ?? '');
    const confirmPassword = String(body.confirmPassword ?? '');

    if (body.action === 'migrate') {
      if (auth.actor.role !== 'owner') return adminError('대표 관리자만 계정을 전환할 수 있습니다.', 403);
      const result = await migrateOwnerAccount({ currentPassword, accountId, newPassword, confirmPassword });
      await clearAdminSession();
      return NextResponse.json({ ok: true, relogin: true, accountId: result.accountId, recoveryCode: result.recoveryCode });
    }

    if (body.action === 'update') {
      if (auth.actor.role !== 'owner') return adminError('대표 관리자만 대표 계정을 바꿀 수 있습니다.', 403);
      const result = await changeOwnerCredentials({ currentPassword, accountId, newPassword, confirmPassword });
      await clearAdminSession();
      return NextResponse.json({ ok: true, relogin: true, accountId: result.accountId });
    }

    if (body.action === 'rotate-recovery') {
      if (auth.actor.role !== 'owner') return adminError('대표 관리자만 복구 코드를 다시 발급할 수 있습니다.', 403);
      const recoveryCode = await rotateOwnerRecoveryCode(currentPassword);
      return NextResponse.json({ ok: true, recoveryCode });
    }

    if (body.action === 'staff-password') {
      if (auth.actor.role === 'owner' || !auth.actor.staffId || !auth.actor.accountId) {
        return adminError('직원은 본인 비밀번호만 변경할 수 있습니다.', 403);
      }
      await changeOwnStaffPassword(auth.actor.staffId, currentPassword, newPassword, confirmPassword);
      await recordAccountEvent({
        actorRole: 'employee',
        actorAccountId: auth.actor.accountId,
        action: 'staff_password_changed',
        targetAccountId: auth.actor.accountId,
      });
      await clearAdminSession();
      return NextResponse.json({ ok: true, relogin: true });
    }

    return adminError('요청한 계정 작업을 찾을 수 없습니다.', 400);
  } catch (error) {
    return failure(error, '계정 정보를 저장하지 못했습니다.');
  }
}
