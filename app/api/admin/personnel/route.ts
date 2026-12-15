import { NextResponse } from 'next/server';
import { adminError, requireManager } from '@/lib/admin/http';
import { listPersonnel, PersonnelError, revealSecret, setEmployment } from '@/lib/admin/personnel';
import { passwordMatchesStaff } from '@/lib/admin/staffStore';
import { ownerLoginId, verifyOwnerCredentials } from '@/lib/admin/session';
import { authenticateDatabaseOwner, getOwnerState } from '@/lib/admin/ownerAccount';

export const dynamic = 'force-dynamic';

function fail(error: unknown) {
  const message = error instanceof Error ? error.message : '인사 정보를 처리하지 못했습니다.';
  const status = error instanceof PersonnelError ? error.status : 400;
  return adminError(message, status);
}

async function reauthenticated(actor: { role: string; staffId: string | null }, password: string): Promise<boolean> {
  if (actor.role === 'owner') {
    try {
      const state = await getOwnerState();
      if (state.migrated) {
        const result = await authenticateDatabaseOwner(state.accountId, password);
        return result.matchedId === true && result.ok === true;
      }
    } catch {
      return false;
    }
    return verifyOwnerCredentials(ownerLoginId(), password);
  }
  if (!actor.staffId) return false;
  return passwordMatchesStaff(actor.staffId, password);
}

export async function GET(request: Request) {
  const auth = await requireManager(request);
  if (auth.error) return auth.error;
  try {
    return NextResponse.json({ ok: true, people: await listPersonnel() });
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: Request) {
  const auth = await requireManager(request);
  if (auth.error) return auth.error;
  const body = await request.json().catch(() => null) as {
    action?: string;
    kind?: 'staff' | 'daily';
    id?: string;
    active?: boolean;
    leaveDate?: string;
    reason?: string;
    field?: 'account' | 'resident';
    password?: string;
  } | null;
  if (body?.kind !== 'staff' && body?.kind !== 'daily') return adminError('대상을 선택하세요.', 400);
  try {
    if (body.action === 'employment') {
      await setEmployment({
        kind: body.kind,
        id: String(body.id ?? ''),
        active: body.active === true,
        leaveDate: body.leaveDate,
        actorName: auth.actor?.name ?? '',
        reason: body.reason ?? '',
      });
      return NextResponse.json({ ok: true });
    }
    if (body.action === 'reveal') {
      if (!auth.actor || !(await reauthenticated(auth.actor, body.password ?? ''))) {
        return adminError('비밀번호를 다시 확인하세요.', 401);
      }
      const value = await revealSecret({
        kind: body.kind,
        id: String(body.id ?? ''),
        field: body.field === 'resident' ? 'resident' : 'account',
        actorName: auth.actor.name,
      });
      return NextResponse.json({ ok: true, value });
    }
    return adminError('처리할 작업을 선택하세요.', 400);
  } catch (error) {
    return fail(error);
  }
}
