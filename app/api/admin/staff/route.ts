import { NextResponse } from 'next/server';
import { recordAccountEvent } from '@/lib/admin/accountLog';
import { adminError, requireManager, requireOwner } from '@/lib/admin/http';
import { createStaffAccount, listStaffAccounts, StaffStoreError } from '@/lib/admin/staffStore';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireManager(request);
  if (auth.error) return auth.error;
  try {
    const deleted = new URL(request.url).searchParams.get('deleted') === '1' && auth.actor?.role === 'owner';
    const staff = await listStaffAccounts(deleted);
    return NextResponse.json({ ok: true, staff });
  } catch (error) {
    if (error instanceof StaffStoreError) return adminError(error.message, error.status);
    return adminError('직원 목록을 불러오지 못했습니다.', 500);
  }
}

export async function POST(request: Request) {
  const auth = await requireOwner(request);
  if (auth.error) return auth.error;
  try {
    const body = (await request.json()) as { displayName?: string; accountId?: string; password?: string; accessLevel?: string };
    const accessLevel = body.accessLevel === 'admin' ? 'admin' : 'staff';
    const staff = await createStaffAccount(
      String(body.displayName ?? ''),
      String(body.accountId ?? ''),
      String(body.password ?? ''),
      accessLevel,
    );
    await recordAccountEvent({
      actorRole: 'owner',
      actorAccountId: auth.actor.accountId || auth.actor.email || 'owner',
      action: 'staff_created',
      targetAccountId: staff.accountId,
    });
    return NextResponse.json({ ok: true, staff }, { status: 201 });
  } catch (error) {
    if (error instanceof StaffStoreError) return adminError(error.message, error.status);
    return adminError(error instanceof Error ? error.message : '직원 계정을 등록하지 못했습니다.', 400);
  }
}
