import { NextResponse } from 'next/server';
import { recordAccountEvent } from '@/lib/admin/accountLog';
import { adminError, requireOwner } from '@/lib/admin/http';
import { deleteStaffAccount, restoreStaffAccount, setStaffActive, StaffStoreError, updateStaffAccount } from '@/lib/admin/staffStore';

export const dynamic = 'force-dynamic';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const auth = await requireOwner(request);
  if (auth.error) return auth.error;
  try {
    const { id } = await context.params;
    const body = (await request.json()) as {
      action?: string;
      displayName?: string;
      accountId?: string;
      password?: string;
      accessLevel?: string;
    };
    const actorAccountId = auth.actor.accountId || auth.actor.email || 'owner';
    if (body.action === 'update') {
      const password = body.password ? String(body.password) : '';
      const accessLevel = body.accessLevel === 'admin' ? 'admin' : body.accessLevel === 'staff' ? 'staff' : undefined;
      const staff = await updateStaffAccount(id, {
        displayName: String(body.displayName ?? ''),
        accountId: String(body.accountId ?? ''),
        password,
        accessLevel,
      });
      await recordAccountEvent({
        actorRole: 'owner',
        actorAccountId,
        action: password ? 'staff_password_reset' : 'staff_updated',
        targetAccountId: staff.accountId,
      });
      return NextResponse.json({ ok: true, staff });
    }
    if (body.action === 'delete') {
      const staff = await deleteStaffAccount(id, auth.actor.name);
      await recordAccountEvent({ actorRole: 'owner', actorAccountId, action: 'staff_deleted', targetAccountId: staff.accountId });
      return NextResponse.json({ ok: true, staff });
    }
    if (body.action === 'restore') {
      const staff = await restoreStaffAccount(id);
      await recordAccountEvent({ actorRole: 'owner', actorAccountId, action: 'staff_restored', targetAccountId: staff.accountId });
      return NextResponse.json({ ok: true, staff });
    }
    if (body.action === 'disable' || body.action === 'enable') {
      const staff = await setStaffActive(id, body.action === 'enable', auth.actor.name);
      await recordAccountEvent({
        actorRole: 'owner',
        actorAccountId,
        action: body.action === 'enable' ? 'staff_enabled' : 'staff_disabled',
        targetAccountId: staff.accountId,
      });
      return NextResponse.json({ ok: true, staff });
    }
    return adminError('요청한 직원 계정 작업을 찾을 수 없습니다.', 400);
  } catch (error) {
    if (error instanceof StaffStoreError) return adminError(error.message, error.status);
    return adminError(error instanceof Error ? error.message : '직원 계정을 수정하지 못했습니다.', 400);
  }
}
