import { NextResponse } from 'next/server';
import { assertSameOrigin, getAdminSession } from './session';

export function adminError(message: string, status: number) {
  return NextResponse.json({ ok: false, error: message }, { status });
}

export async function requireAdmin(request: Request) {
  try {
    assertSameOrigin(request);
  } catch (error) {
    return { error: adminError(error instanceof Error ? error.message : '허용되지 않은 요청입니다.', 403) };
  }

  const session = await getAdminSession();
  if (!session) {
    return { error: adminError('관리자 로그인이 필요합니다.', 401) };
  }
  return { session };
}
