import { NextResponse } from 'next/server';
import { adminError } from '@/lib/admin/http';
import { clearLoginFailures, isLoginBlocked, loginClientKey, recordLoginFailure } from '@/lib/admin/loginAttempts';
import {
  assertSameOrigin,
  isAdminAuthConfigured,
  setAdminSession,
  verifyAdminCredentials,
} from '@/lib/admin/session';

export const dynamic = 'force-dynamic';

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

  const body = (await request.json().catch(() => null)) as { email?: string; password?: string } | null;
  const email = body?.email ?? '';
  const password = body?.password ?? '';

  if (!verifyAdminCredentials(email, password)) {
    await recordLoginFailure(clientKey);
    return adminError('이메일 또는 비밀번호가 올바르지 않습니다.', 401);
  }

  await clearLoginFailures(clientKey);
  await setAdminSession(email);
  return NextResponse.json({ ok: true });
}
