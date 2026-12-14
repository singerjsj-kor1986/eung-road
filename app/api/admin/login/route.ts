import { NextResponse } from 'next/server';
import { adminError } from '@/lib/admin/http';
import { clearLoginFailures, isLoginBlocked, loginClientKey, recordLoginFailure } from '@/lib/admin/loginAttempts';
import {
  assertSameOrigin,
  isAdminAuthConfigured,
  isOwnerLoginId,
  setEmployeeSession,
  setOwnerSession,
  verifyOwnerCredentials,
} from '@/lib/admin/session';
import { authenticateStaff } from '@/lib/admin/staffStore';

export const dynamic = 'force-dynamic';

const INVALID = '아이디 또는 비밀번호가 올바르지 않습니다.';

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
  } catch (error) {
    return adminError(error instanceof Error ? error.message : '허용되지 않은 요청입니다.', 403);
  }

  if (!isAdminAuthConfigured()) {
    return adminError('관리자 인증 환경변수가 설정되지 않아 로그인할 수 없습니다.', 503);
  }

  const clientKey = loginClientKey(request);
  if (await isLoginBlocked(clientKey)) {
    return adminError('로그인 시도가 많습니다. 15분 뒤에 다시 시도하세요.', 429);
  }

  const body = (await request.json().catch(() => null)) as { loginId?: string; password?: string } | null;
  const loginId = body?.loginId ?? '';
  const password = body?.password ?? '';

  if (isOwnerLoginId(loginId)) {
    if (!verifyOwnerCredentials(loginId, password)) {
      await recordLoginFailure(clientKey);
      return adminError(INVALID, 401);
    }
    await clearLoginFailures(clientKey);
    await setOwnerSession(loginId);
    return NextResponse.json({ ok: true, role: 'owner', name: '대표' });
  }

  try {
    const staff = await authenticateStaff(loginId, password);
    if (!staff.ok) {
      if (staff.inactive) return adminError('사용이 중지된 계정입니다. 대표 관리자에게 문의하세요.', 403);
      await recordLoginFailure(clientKey);
      return adminError(INVALID, 401);
    }
    await clearLoginFailures(clientKey);
    await setEmployeeSession(staff);
    return NextResponse.json({ ok: true, role: 'employee', name: staff.name });
  } catch {
    await recordLoginFailure(clientKey);
    return adminError(INVALID, 401);
  }
}
