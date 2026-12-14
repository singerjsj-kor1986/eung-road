import { NextResponse } from 'next/server';
import { adminError, requireOwner } from '@/lib/admin/http';
import { setStaffActive, StaffStoreError, updateStaffAccount } from '@/lib/admin/staffStore';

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
    };
    if (body.action === 'update') {
      const staff = await updateStaffAccount(id, {
        displayName: String(body.displayName ?? ''),
        accountId: String(body.accountId ?? ''),
        password: body.password ? String(body.password) : '',
      });
      return NextResponse.json({ ok: true, staff });
    }
    if (body.action === 'disable' || body.action === 'enable') {
      const staff = await setStaffActive(id, body.action === 'enable');
      return NextResponse.json({ ok: true, staff });
    }
    return adminError('요청한 직원 계정 작업을 찾을 수 없습니다.', 400);
  } catch (error) {
    if (error instanceof StaffStoreError) return adminError(error.message, error.status);
    return adminError(error instanceof Error ? error.message : '직원 계정을 수정하지 못했습니다.', 400);
  }
}
